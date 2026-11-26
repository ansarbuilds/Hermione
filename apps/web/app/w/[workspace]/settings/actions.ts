"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  can,
  defaultSoftwareStatuses,
  formatIssueKey,
  type Action,
  type CustomFieldType,
  type Issue,
  type IssueType,
  type Priority,
  type StatusCategory,
  type Workspace,
} from "@hermione/domain";
import { event } from "@/lib/activity";
import { attempt } from "@/lib/attempt";
import { parseCsv } from "@/lib/csv";
import { execute } from "@/lib/assistant/execute";
import { clearUndo, createWorkspace, deleteWorkspace, mutateWorkspace, readProfile, resetSample, stepHistory } from "@/lib/local-store";
import { isTemplate, templateCalls } from "@/lib/project-templates";
import { currentMember, getWorkspace } from "@/lib/workspace";

async function actor(slug: string, action: Action) {
  const result = await getWorkspace(slug);
  if (!result) throw new Error("Workspace not found.");
  const member = currentMember(result.workspace);
  if (!member || !can(member.membership, action)) throw new Error("You don't have permission to do that.");
  return member.user.id;
}

const done = (slug: string) => revalidatePath(`/w/${slug}`, "layout");
const keyOf = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 24) || "status";

// ---------------------------------------------------------------- project

export async function updateProject(slug: string, input: { name: string; description: string }) {
  return attempt(async () => {
    await actor(slug, "project.manage");
    const name = input.name.trim().slice(0, 60);
    if (!name) throw new Error("Name the project.");
    await mutateWorkspace(slug, (workspace) => {
      workspace.project.name = name;
      workspace.project.description = input.description.trim().slice(0, 400);
      workspace.name = name;
    });
    done(slug);
  });
}

// ---------------------------------------------------------------- workflow

export async function saveStatus(slug: string, input: { id?: string; name: string; category: StatusCategory }) {
  return attempt(async () => {
    await actor(slug, "project.manage");
    const name = input.name.trim().slice(0, 40);
    if (!name) throw new Error("Name the status.");
    if (!["todo", "in_progress", "done"].includes(input.category)) throw new Error("Pick a category.");
    await mutateWorkspace(slug, (workspace) => {
      const statuses = workspace.workflow.statuses;
      if (input.id) {
        const status = statuses.find((item) => item.id === input.id);
        if (!status) throw new Error("That status no longer exists.");
        status.name = name;
        status.category = input.category;
      } else {
        if (statuses.some((item) => item.name.toLowerCase() === name.toLowerCase())) throw new Error("There is already a status with that name.");
        let key = keyOf(name);
        while (statuses.some((item) => item.key === key)) key = `${key}_2`;
        statuses.push({ id: randomUUID(), key, name, category: input.category, position: Math.max(-1, ...statuses.map((item) => item.position)) + 1 });
      }
    });
    done(slug);
  });
}

export async function moveStatus(slug: string, statusId: string, direction: -1 | 1) {
  return attempt(async () => {
    await actor(slug, "project.manage");
    await mutateWorkspace(slug, (workspace) => {
      const list = [...workspace.workflow.statuses].sort((a, b) => a.position - b.position);
      const index = list.findIndex((item) => item.id === statusId);
      const other = list[index + direction];
      if (index < 0 || !other) return;
      [list[index], list[index + direction]] = [other, list[index]!];
      list.forEach((item, i) => {
        item.position = i;
      });
    });
    done(slug);
  });
}

/** Remove a status; its issues move to `targetId`. */
export async function deleteStatus(slug: string, statusId: string, targetId: string) {
  return attempt(async () => {
    await actor(slug, "project.manage");
    await mutateWorkspace(slug, (workspace) => {
      if (workspace.workflow.statuses.length <= 2) throw new Error("A workflow needs at least two statuses.");
      if (statusId === targetId || !workspace.workflow.statuses.some((item) => item.id === targetId)) throw new Error("Pick where its issues should go.");
      for (const issue of workspace.issues) if (issue.statusId === statusId) issue.statusId = targetId;
      workspace.workflow.statuses = workspace.workflow.statuses.filter((item) => item.id !== statusId);
      [...workspace.workflow.statuses].sort((a, b) => a.position - b.position).forEach((item, i) => {
        item.position = i;
      });
      if (!workspace.workflow.statuses.some((item) => item.category === "done")) throw new Error("Keep at least one Done status.");
    });
    done(slug);
  });
}

// ---------------------------------------------------------------- people

export async function savePerson(slug: string, input: { id?: string; name: string; handle: string; email: string }) {
  return attempt(async () => {
    await actor(slug, "workspace.manage");
    const name = input.name.trim().slice(0, 60);
    const handle = input.handle.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 32);
    if (!name) throw new Error("Add a name.");
    if (handle.length < 2) throw new Error("A handle needs at least two letters or numbers.");
    await mutateWorkspace(slug, (workspace) => {
      if (workspace.users.some((user) => user.handle === handle && user.id !== input.id)) throw new Error(`@${handle} is taken.`);
      if (input.id) {
        const user = workspace.users.find((item) => item.id === input.id);
        if (!user) throw new Error("That person no longer exists.");
        Object.assign(user, { name, handle, email: input.email.trim().slice(0, 120) });
      } else {
        const id = randomUUID();
        workspace.users.push({ id, name, handle, email: input.email.trim().slice(0, 120) });
        workspace.memberships.push({ userId: id, orgRole: "member", projectRole: "contributor" });
      }
    });
    done(slug);
  });
}

export async function removePerson(slug: string, userId: string) {
  return attempt(async () => {
    const me = await actor(slug, "workspace.manage");
    if (userId === me) throw new Error("You can't remove yourself.");
    await mutateWorkspace(slug, (workspace) => {
      workspace.users = workspace.users.filter((user) => user.id !== userId);
      workspace.memberships = workspace.memberships.filter((membership) => membership.userId !== userId);
      for (const issue of workspace.issues) {
        if (issue.assigneeId === userId) issue.assigneeId = null;
        if (issue.reporterId === userId) issue.reporterId = me;
        issue.watcherIds = (issue.watcherIds ?? []).filter((id) => id !== userId);
      }
    });
    done(slug);
  });
}

// ---------------------------------------------------------------- labels

export async function saveLabel(slug: string, input: { name: string; rename?: string; color: string }) {
  return attempt(async () => {
    await actor(slug, "project.manage");
    if (!/^#[0-9a-f]{6}$/i.test(input.color)) throw new Error("Pick a colour.");
    const next = (input.rename ?? input.name).trim().slice(0, 40);
    if (!next) throw new Error("A label needs a name.");
    await mutateWorkspace(slug, (workspace) => {
      const lower = input.name.toLowerCase();
      if (next.toLowerCase() !== lower) {
        for (const issue of workspace.issues) {
          if (issue.labels.some((label) => label.toLowerCase() === lower)) {
            issue.labels = [...new Set(issue.labels.map((label) => (label.toLowerCase() === lower ? next : label)))];
          }
        }
      }
      workspace.labels = [...(workspace.labels ?? []).filter((label) => label.name.toLowerCase() !== lower && label.name.toLowerCase() !== next.toLowerCase()), { name: next, color: input.color }];
    });
    done(slug);
  });
}

export async function deleteLabel(slug: string, name: string) {
  return attempt(async () => {
    await actor(slug, "project.manage");
    await mutateWorkspace(slug, (workspace) => {
      const lower = name.toLowerCase();
      for (const issue of workspace.issues) issue.labels = issue.labels.filter((label) => label.toLowerCase() !== lower);
      workspace.labels = (workspace.labels ?? []).filter((label) => label.name.toLowerCase() !== lower);
    });
    done(slug);
  });
}

// ---------------------------------------------------------------- custom fields

export async function saveCustomField(slug: string, input: { id?: string; name: string; type: CustomFieldType; options: string }) {
  return attempt(async () => {
    await actor(slug, "project.manage");
    const name = input.name.trim().slice(0, 40);
    if (!name) throw new Error("Name the field.");
    if (!["text", "number", "select", "date"].includes(input.type)) throw new Error("Pick a type.");
    const options = input.type === "select" ? [...new Set(input.options.split(",").map((item) => item.trim()).filter(Boolean))].slice(0, 30) : undefined;
    if (input.type === "select" && !options?.length) throw new Error("List the choices, separated by commas.");
    await mutateWorkspace(slug, (workspace) => {
      const fields = workspace.customFields ?? [];
      const existing = input.id ? fields.find((field) => field.id === input.id) : undefined;
      if (existing) Object.assign(existing, { name, type: input.type, options });
      else fields.push({ id: randomUUID(), name, type: input.type, options });
      workspace.customFields = fields;
    });
    done(slug);
  });
}

export async function deleteCustomField(slug: string, id: string) {
  return attempt(async () => {
    await actor(slug, "project.manage");
    await mutateWorkspace(slug, (workspace) => {
      workspace.customFields = (workspace.customFields ?? []).filter((field) => field.id !== id);
      for (const issue of workspace.issues) if (issue.customFields) delete issue.customFields[id];
    });
    done(slug);
  });
}

export async function setCustomValue(slug: string, issueId: string, fieldId: string, raw: string) {
  return attempt(async () => {
    await actor(slug, "issue.edit");
    await mutateWorkspace(slug, (workspace) => {
      const field = (workspace.customFields ?? []).find((item) => item.id === fieldId);
      const issue = workspace.issues.find((item) => item.id === issueId);
      if (!field || !issue) throw new Error("That field no longer exists.");
      const value = raw.trim();
      let stored: string | number | null = value || null;
      if (value && field.type === "number") {
        const n = Number(value);
        if (!Number.isFinite(n)) throw new Error(`${field.name} needs a number.`);
        stored = n;
      }
      if (value && field.type === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error("Use a valid date.");
      if (value && field.type === "select" && !field.options?.includes(value)) throw new Error("Pick one of the choices.");
      issue.customFields = { ...(issue.customFields ?? {}), [fieldId]: stored };
      issue.updatedAt = new Date().toISOString();
    });
    done(slug);
  });
}

// ---------------------------------------------------------------- import

const types: IssueType[] = ["epic", "story", "task", "bug", "subtask"];
const priorities: Priority[] = ["highest", "high", "medium", "low", "lowest"];

/**
 * Import issues from CSV. The first row names the columns; recognised:
 * summary (required), type, priority, status, assignee, points, labels,
 * description, due. Unknown columns are ignored.
 */
export async function importIssues(slug: string, form: FormData) {
  return attempt(async () => {
    const me = await actor(slug, "issue.create");
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) throw new Error("Choose a CSV file.");
    if (file.size > 5 * 1024 * 1024) throw new Error("Keep the file under 5 MB.");
    const rows = parseCsv(await file.text());
    const header = (rows.shift() ?? []).map((cell) => cell.trim().toLowerCase());
    const col = (name: string) => header.indexOf(name);
    if (col("summary") < 0) throw new Error("The first row needs a “summary” column.");
    let created = 0;
    await mutateWorkspace(slug, (workspace) => {
      const statuses = [...workspace.workflow.statuses].sort((a, b) => a.position - b.position);
      let number = Math.max(0, ...workspace.issues.map((issue) => issue.number));
      let rank = Math.max(0, ...workspace.issues.map((issue) => issue.rank));
      const now = new Date().toISOString();
      for (const row of rows) {
        const get = (name: string) => (col(name) >= 0 ? (row[col(name)] ?? "").trim() : "");
        const summary = get("summary").slice(0, 255);
        if (!summary) continue;
        const type = types.find((item) => item === get("type").toLowerCase()) ?? "task";
        const priority = priorities.find((item) => item === get("priority").toLowerCase()) ?? "medium";
        const status = statuses.find((item) => item.name.toLowerCase() === get("status").toLowerCase()) ?? statuses[0]!;
        const who = get("assignee").toLowerCase().replace(/^@/, "");
        const assignee = who ? workspace.users.find((user) => user.handle === who || user.name.toLowerCase() === who || user.email.toLowerCase() === who) : undefined;
        const points = Number(get("points"));
        const due = /^\d{4}-\d{2}-\d{2}$/.test(get("due")) ? get("due") : null;
        number += 1;
        rank += 10;
        const issue: Issue = {
          id: randomUUID(),
          number,
          key: formatIssueKey(workspace.project.key, number),
          type,
          summary,
          description: get("description"),
          statusId: status.id,
          priority,
          reporterId: me,
          assigneeId: assignee?.id ?? null,
          parentId: null,
          sprintId: null,
          storyPoints: Number.isInteger(points) && points >= 0 && points <= 100 && get("points") !== "" ? points : null,
          rank,
          dueOn: due,
          labels: get("labels").split(/[;,]/).map((label) => label.trim()).filter(Boolean),
          comments: [],
          createdAt: now,
          updatedAt: now,
          activity: [event(me, "created", "from CSV")],
          watcherIds: [me],
        };
        workspace.issues.push(issue);
        created += 1;
      }
    });
    if (!created) throw new Error("No rows had a summary, so nothing was imported.");
    done(slug);
    return created;
  });
}

// ---------------------------------------------------------------- workspaces

export async function createProject(input: { name: string; key: string; you: string; template?: string }) {
  const outcome = await attempt(async () => {
    const name = input.name.trim().slice(0, 60);
    const key = input.key.trim().toUpperCase();
    if (!name) throw new Error("Name the project.");
    if (!/^[A-Z][A-Z0-9]{1,9}$/.test(key)) throw new Error("A key is 2–10 capital letters or digits, starting with a letter (like WEB).");
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || key.toLowerCase();
    const profile = await readProfile();
    const youName = input.you.trim().slice(0, 60) || profile?.name || "You";
    const youId = randomUUID();
    const now = new Date().toISOString();
    const workspace: Workspace = {
      id: randomUUID(),
      slug,
      name,
      project: { id: randomUUID(), key, name, description: "", type: "software" },
      workflow: {
        id: randomUUID(),
        name: "Software default",
        statuses: defaultSoftwareStatuses.map((status) => ({ id: randomUUID(), key: status.key, name: status.name, category: status.category, position: status.position })),
      },
      users: [{ id: youId, name: youName, handle: profile?.handle || youName.toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 20) || "me", email: "" }],
      memberships: [{ userId: youId, orgRole: "owner", projectRole: "admin" }],
      sprint: null,
      sprints: [],
      issues: [],
      space: { id: randomUUID(), key: `${key}DOCS`.slice(0, 10), name: `${name} handbook`, description: "Notes on how the project works and why." },
      pages: [
        {
          id: randomUUID(),
          title: "Welcome",
          slug: "welcome",
          parentId: null,
          body: `This is the handbook for ${name}. Write down how things work and why decisions were made.\n\n## Next steps\n\n- [ ] Create the first issue (press C)\n- [ ] Plan a sprint\n- [ ] Invite people from Settings`,
          status: "current",
          position: 0,
          authorId: youId,
          updatedAt: now,
          comments: [],
          icon: "👋",
          cover: "aurora",
        },
      ],
    };
    await createWorkspace(workspace);
    if (isTemplate(input.template) && input.template !== "blank") {
      const result = await execute(slug, templateCalls(input.template, key));
      // The template is part of creating the project, not something to undo.
      await clearUndo(slug);
      if (result.changes === 0) throw new Error("The project was made, but the example items couldn't be added.");
    }
    return slug;
  });
  if (!outcome.ok) return outcome;
  revalidatePath("/", "layout");
  redirect(`/w/${outcome.value}`);
}

export async function removeWorkspace(slug: string) {
  const outcome = await attempt(async () => {
    await actor(slug, "workspace.manage");
    await deleteWorkspace(slug);
  });
  if (!outcome.ok) return outcome;
  revalidatePath("/", "layout");
  redirect("/app");
}

export async function resetSampleWorkspace(slug: string) {
  const outcome = await attempt(async () => {
    await actor(slug, "workspace.manage");
    await resetSample();
  });
  if (!outcome.ok) return outcome;
  revalidatePath("/", "layout");
  redirect("/w/hermione");
}

// ---------------------------------------------------------------- undo

export async function undoLast(slug: string, direction: "undo" | "redo") {
  return attempt(async () => {
    await actor(slug, "issue.edit");
    const moved = await stepHistory(slug, direction);
    if (!moved) throw new Error(direction === "undo" ? "Nothing to undo." : "Nothing to redo.");
    done(slug);
  });
}

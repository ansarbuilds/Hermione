"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { importRowsFrom, importSourceLabel } from "@hermione/core";
import { can, defaultSoftwareStatuses, type Action, type CustomFieldType, type StatusCategory, type Workspace } from "@hermione/domain";
import { attempt } from "@/lib/attempt";
import { commit } from "@/lib/commit";
import { execute } from "@hermione/core/assistant";
import { assistantIO } from "@/lib/assistant";
import { clearUndo, createWorkspace, deleteWorkspace, readProfile, resetSample, stepHistory, undoHistory } from "@/lib/local-store";
import { isTemplate, templateCalls } from "@/lib/project-templates";
import { currentMember, getWorkspace } from "@/lib/workspace";

// Rules live in @hermione/core (project.ts); each action is one change.
// Creating, removing and resetting projects, and undo, are about the store, so they stay here.

async function actor(slug: string, action: Action) {
  const result = await getWorkspace(slug);
  if (!result) throw new Error("Workspace not found.");
  const member = currentMember(result.workspace);
  if (!member || !can(member.membership, action)) throw new Error("You don't have permission to do that.");
  return member.user.id;
}

const done = (slug: string) => revalidatePath(`/w/${slug}`, "layout");

export async function saveStatusRules(slug: string, statusId: string, from: string[], requires: string[]) {
  return attempt(() => commit(slug, { type: "status.rules", statusId, from, requires }));
}

export async function setProjectLook(slug: string, look: { icon?: string | null; color?: string | null }) {
  return attempt(() => commit(slug, { type: "project.look", ...look }));
}

export async function setProjectArchived(slug: string, archived: boolean) {
  return attempt(() => commit(slug, { type: "project.archive", archived }));
}

export async function updateProject(slug: string, input: { name: string; description: string }) {
  return attempt(() => commit(slug, { type: "project.update", ...input }));
}

export async function saveStatus(slug: string, input: { id?: string; name: string; category: StatusCategory }) {
  return attempt(() => commit(slug, { type: "status.save", ...input }));
}

export async function moveStatus(slug: string, statusId: string, direction: -1 | 1) {
  return attempt(() => commit(slug, { type: "status.move", statusId, direction }));
}

/** Remove a status; its issues move to `targetId`. */
export async function deleteStatus(slug: string, statusId: string, targetId: string) {
  return attempt(() => commit(slug, { type: "status.delete", statusId, targetId }));
}

export async function savePerson(slug: string, input: { id?: string; name: string; handle: string; email: string }) {
  return attempt(() => commit(slug, { type: "person.save", ...input }));
}

export async function removePerson(slug: string, userId: string) {
  return attempt(() => commit(slug, { type: "person.remove", userId }));
}

export async function saveLabel(slug: string, input: { name: string; rename?: string; color: string }) {
  return attempt(() => commit(slug, { type: "label.save", ...input }));
}

export async function deleteLabel(slug: string, name: string) {
  return attempt(() => commit(slug, { type: "label.delete", name }));
}

export async function saveCustomField(slug: string, input: { id?: string; name: string; type: CustomFieldType; options: string }) {
  return attempt(() => commit(slug, { type: "field.save", id: input.id, name: input.name, fieldType: input.type, options: input.options }));
}

export async function deleteCustomField(slug: string, id: string) {
  return attempt(() => commit(slug, { type: "field.delete", fieldId: id }));
}

export async function setCustomValue(slug: string, issueId: string, fieldId: string, raw: string) {
  return attempt(() => commit(slug, { type: "field.value", issueId, fieldId, value: raw }));
}

/**
 * Import issues (C37) from a Jira or Linear CSV export, a Trello board's JSON,
 * GitHub issues as JSON, or a CSV whose first row names Hermione's columns:
 * summary (required), type, priority, status, assignee, points, labels,
 * description, due. Unknown columns are ignored.
 */
export async function importIssues(slug: string, form: FormData) {
  return attempt(async () => {
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) throw new Error("Choose a CSV or JSON file.");
    if (file.size > 5 * 1024 * 1024) throw new Error("Keep the file under 5 MB.");
    const result = await getWorkspace(slug);
    if (!result) throw new Error("Workspace not found.");
    const { source, rows } = importRowsFrom(result.workspace, file.name, await file.text());
    const label = importSourceLabel[source];
    const count = (await commit(slug, { type: "issue.import", rows: rows.map((row) => ({ ...row, _from: label })) })).count;
    return { count, source: label };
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
      const result = await execute(assistantIO, slug, templateCalls(input.template, key));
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

/** The last 30 changes you can step back through, newest first (C25). */
export async function historyFor(slug: string) {
  return attempt(() => undoHistory(slug));
}

/** Undo (or redo) several steps at once: jump back to any point in the history. */
export async function jumpHistory(slug: string, direction: "undo" | "redo", count: number) {
  return attempt(async () => {
    await actor(slug, "issue.edit");
    const moved = await stepHistory(slug, direction, Math.max(1, Math.min(30, Math.floor(count))));
    if (!moved) throw new Error(direction === "undo" ? "Nothing to undo." : "Nothing to redo.");
    done(slug);
  });
}

export async function undoLast(slug: string, direction: "undo" | "redo") {
  return attempt(async () => {
    await actor(slug, "issue.edit");
    const moved = await stepHistory(slug, direction);
    if (!moved) throw new Error(direction === "undo" ? "Nothing to undo." : "Nothing to redo.");
    done(slug);
  });
}

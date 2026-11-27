import { formatIssueKey, lastRank, rankBetween, type CustomFieldType, type Issue, type StatusCategory, type Workspace } from "@hermione/domain";
import { event } from "./activity";
import { CoreError, type Ctx, invalid } from "./context";
import { findIssue } from "./issues";
import { issueTypes, priorities } from "./format";

const keyOf = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 24) || "status";

export function updateProject(workspace: Workspace, input: { name: string; description: string }) {
  const name = input.name.trim().slice(0, 60);
  if (!name) invalid("Name the project.");
  workspace.project.name = name;
  workspace.project.description = input.description.trim().slice(0, 400);
  workspace.name = name;
}

export const projectColors = ["indigo", "violet", "teal", "green", "orange", "rose", "amber", "slate"] as const;

/** Icon and colour (C30). An empty icon goes back to the project key. */
export function setProjectLook(workspace: Workspace, input: { icon?: string | null; color?: string | null }) {
  if (input.icon !== undefined) {
    const icon = (input.icon ?? "").trim();
    if ([...icon].length > 2) invalid("Pick one emoji for the icon.");
    workspace.project.icon = icon || null;
  }
  if (input.color !== undefined) {
    if (input.color && !(projectColors as readonly string[]).includes(input.color)) invalid("Pick one of the project colours.");
    workspace.project.color = input.color || null;
  }
}

export function setProjectArchived(workspace: Workspace, archived: boolean) {
  if (archived) workspace.project.archived = true;
  else delete workspace.project.archived;
}

// ---------------------------------------------------------------- workflow

const requirable = ["assigneeId", "storyPoints", "dueOn", "description", "estimateMinutes"] as const;

/** Which statuses may move into this one, and what an issue needs first (C26). */
export function setStatusRules(workspace: Workspace, statusId: string, from: string[] | null, requires: string[]) {
  const status = workspace.workflow.statuses.find((item) => item.id === statusId);
  if (!status) invalid("That status no longer exists.");
  const known = new Set(workspace.workflow.statuses.map((item) => item.id));
  const sources = (from ?? []).filter((id) => known.has(id) && id !== statusId);
  if (sources.length) status!.from = sources;
  else delete status!.from;
  const needs = requires.filter((field): field is (typeof requirable)[number] => (requirable as readonly string[]).includes(field));
  if (needs.length) status!.requires = [...new Set(needs)];
  else delete status!.requires;
}


export function saveStatus(workspace: Workspace, input: { id?: string; name: string; category: StatusCategory }, ctx: Ctx) {
  const name = input.name.trim().slice(0, 40);
  if (!name) invalid("Name the status.");
  if (!["todo", "in_progress", "done"].includes(input.category)) invalid("Pick a category.");
  const statuses = workspace.workflow.statuses;
  if (input.id) {
    const status = statuses.find((item) => item.id === input.id);
    if (!status) throw new CoreError("That status no longer exists.", "not_found");
    status.name = name;
    status.category = input.category;
    return;
  }
  if (statuses.some((item) => item.name.toLowerCase() === name.toLowerCase())) invalid("There is already a status with that name.");
  let key = keyOf(name);
  while (statuses.some((item) => item.key === key)) key = `${key}_2`;
  statuses.push({ id: ctx.id(), key, name, category: input.category, position: Math.max(-1, ...statuses.map((item) => item.position)) + 1 });
}

export function moveStatus(workspace: Workspace, statusId: string, direction: -1 | 1) {
  const list = [...workspace.workflow.statuses].sort((a, b) => a.position - b.position);
  const index = list.findIndex((item) => item.id === statusId);
  const other = list[index + direction];
  if (index < 0 || !other) return;
  [list[index], list[index + direction]] = [other, list[index]!];
  list.forEach((item, i) => {
    item.position = i;
  });
}

/** Remove a status; its issues move to `targetId`. */
export function deleteStatus(workspace: Workspace, statusId: string, targetId: string) {
  if (workspace.workflow.statuses.length <= 2) invalid("A workflow needs at least two statuses.");
  if (statusId === targetId || !workspace.workflow.statuses.some((item) => item.id === targetId)) invalid("Pick where its issues should go.");
  const remaining = workspace.workflow.statuses.filter((item) => item.id !== statusId);
  if (!remaining.some((item) => item.category === "done")) invalid("Keep at least one Done status.");
  for (const issue of workspace.issues) if (issue.statusId === statusId) issue.statusId = targetId;
  workspace.workflow.statuses = remaining;
  [...remaining].sort((a, b) => a.position - b.position).forEach((item, i) => {
    item.position = i;
  });
}

// ---------------------------------------------------------------- people

export function savePerson(workspace: Workspace, input: { id?: string; name: string; handle: string; email: string }, ctx: Ctx) {
  const name = input.name.trim().slice(0, 60);
  const handle = input.handle.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 32);
  if (!name) invalid("Add a name.");
  if (handle.length < 2) invalid("A handle needs at least two letters or numbers.");
  if (workspace.users.some((user) => user.handle === handle && user.id !== input.id)) invalid(`@${handle} is taken.`);
  const email = input.email.trim().slice(0, 120);
  if (input.id) {
    const user = workspace.users.find((item) => item.id === input.id);
    if (!user) throw new CoreError("That person no longer exists.", "not_found");
    Object.assign(user, { name, handle, email });
    return;
  }
  const id = ctx.id();
  workspace.users.push({ id, name, handle, email });
  workspace.memberships.push({ userId: id, orgRole: "member", projectRole: "contributor" });
}

export function removePerson(workspace: Workspace, userId: string, ctx: Ctx) {
  if (userId === ctx.actorId) invalid("You can't remove yourself.");
  workspace.users = workspace.users.filter((user) => user.id !== userId);
  workspace.memberships = workspace.memberships.filter((membership) => membership.userId !== userId);
  for (const issue of workspace.issues) {
    if (issue.assigneeId === userId) issue.assigneeId = null;
    if (issue.reporterId === userId) issue.reporterId = ctx.actorId;
    issue.watcherIds = (issue.watcherIds ?? []).filter((id) => id !== userId);
  }
}

// ---------------------------------------------------------------- labels

export function saveLabel(workspace: Workspace, input: { name: string; rename?: string; color: string }) {
  if (!/^#[0-9a-f]{6}$/i.test(input.color)) invalid("Pick a colour.");
  const next = (input.rename ?? input.name).trim().slice(0, 40);
  if (!next) invalid("A label needs a name.");
  const lower = input.name.toLowerCase();
  if (next.toLowerCase() !== lower) {
    for (const issue of workspace.issues) {
      if (issue.labels.some((label) => label.toLowerCase() === lower)) {
        issue.labels = [...new Set(issue.labels.map((label) => (label.toLowerCase() === lower ? next : label)))];
      }
    }
  }
  workspace.labels = [
    ...(workspace.labels ?? []).filter((label) => label.name.toLowerCase() !== lower && label.name.toLowerCase() !== next.toLowerCase()),
    { name: next, color: input.color },
  ];
}

export function deleteLabel(workspace: Workspace, name: string) {
  const lower = name.toLowerCase();
  for (const issue of workspace.issues) issue.labels = issue.labels.filter((label) => label.toLowerCase() !== lower);
  workspace.labels = (workspace.labels ?? []).filter((label) => label.name.toLowerCase() !== lower);
}

// ---------------------------------------------------------------- custom fields

export function saveCustomField(workspace: Workspace, input: { id?: string; name: string; type: CustomFieldType; options: string }, ctx: Ctx) {
  const name = input.name.trim().slice(0, 40);
  if (!name) invalid("Name the field.");
  if (!["text", "number", "select", "date"].includes(input.type)) invalid("Pick a type.");
  const options = input.type === "select" ? [...new Set(input.options.split(",").map((item) => item.trim()).filter(Boolean))].slice(0, 30) : undefined;
  if (input.type === "select" && !options?.length) invalid("List the choices, separated by commas.");
  const fields = workspace.customFields ?? [];
  const existing = input.id ? fields.find((field) => field.id === input.id) : undefined;
  if (existing) Object.assign(existing, { name, type: input.type, options });
  else fields.push({ id: ctx.id(), name, type: input.type, options });
  workspace.customFields = fields;
}

export function deleteCustomField(workspace: Workspace, id: string) {
  workspace.customFields = (workspace.customFields ?? []).filter((field) => field.id !== id);
  for (const issue of workspace.issues) if (issue.customFields) delete issue.customFields[id];
}

export function setCustomValue(workspace: Workspace, issueId: string, fieldId: string, raw: string, ctx: Ctx) {
  const field = (workspace.customFields ?? []).find((item) => item.id === fieldId);
  if (!field) throw new CoreError("That field no longer exists.", "not_found");
  const [, issue] = findIssue(workspace, issueId);
  const value = raw.trim();
  let stored: string | number | null = value || null;
  if (value && field.type === "number") {
    const n = Number(value);
    if (!Number.isFinite(n)) invalid(`${field.name} needs a number.`);
    stored = n;
  }
  if (value && field.type === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(value)) invalid("Use a valid date.");
  if (value && field.type === "select" && !field.options?.includes(value)) invalid("Pick one of the choices.");
  issue.customFields = { ...(issue.customFields ?? {}), [fieldId]: stored };
  issue.updatedAt = ctx.now;
}

// ---------------------------------------------------------------- import

/** One imported row, by column name (summary, type, priority, status, assignee, points, labels, description, due). */
export type ImportRow = Record<string, string>;

/** Add issues from spreadsheet rows. Rows without a summary are skipped. Returns how many were added. */
export function importIssues(workspace: Workspace, rows: ImportRow[], ctx: Ctx): number {
  const statuses = [...workspace.workflow.statuses].sort((a, b) => a.position - b.position);
  let number = Math.max(0, ...workspace.issues.map((issue) => issue.number));
  let rank = lastRank(workspace.issues.map((issue) => issue.rank));
  let created = 0;
  for (const row of rows) {
    const get = (name: string) => (row[name] ?? "").trim();
    const summary = get("summary").slice(0, 255);
    if (!summary) continue;
    const who = get("assignee").toLowerCase().replace(/^@/, "");
    const assignee = who ? workspace.users.find((user) => user.handle === who || user.name.toLowerCase() === who || user.email.toLowerCase() === who) : undefined;
    const points = Number(get("points"));
    number += 1;
    rank = rankBetween(rank, null);
    const issue: Issue = {
      id: ctx.id(),
      number,
      key: formatIssueKey(workspace.project.key, number),
      type: issueTypes.find((item) => item === get("type").toLowerCase()) ?? "task",
      summary,
      description: get("description"),
      statusId: (statuses.find((item) => item.name.toLowerCase() === get("status").toLowerCase()) ?? statuses[0]!).id,
      priority: priorities.find((item) => item === get("priority").toLowerCase()) ?? "medium",
      reporterId: ctx.actorId,
      assigneeId: assignee?.id ?? null,
      parentId: null,
      sprintId: null,
      storyPoints: get("points") !== "" && Number.isInteger(points) && points >= 0 && points <= 100 ? points : null,
      rank,
      dueOn: /^\d{4}-\d{2}-\d{2}$/.test(get("due")) ? get("due") : null,
      labels: get("labels").split(/[;,]/).map((label) => label.trim()).filter(Boolean),
      comments: [],
      createdAt: ctx.now,
      updatedAt: ctx.now,
      activity: [event(ctx, "created", `from ${get("_from") || "CSV"}`)],
      watcherIds: [ctx.actorId],
    };
    workspace.issues.push(issue);
    created += 1;
  }
  if (!created) invalid("No rows had a summary, so nothing was imported.");
  return created;
}

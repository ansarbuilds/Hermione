"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { can, formatIssueKey, type Issue, type IssueType, type Priority, type Workspace } from "@hermione/domain";
import { event, withChanges } from "@/lib/activity";
import { saveIssue } from "@/lib/local-store";
import { currentMember, getWorkspace } from "@/lib/workspace";

export type IssueFormState = { error: string | null; values?: Record<string, string>; attempt?: number };

function failed(state: IssueFormState, form: FormData, error: string): IssueFormState {
  const values: Record<string, string> = {};
  for (const [name, value] of form.entries()) if (typeof value === "string") values[name] = value;
  return { error, values, attempt: (state.attempt ?? 0) + 1 };
}

const issueTypes: IssueType[] = ["epic", "story", "task", "bug", "subtask"];
const priorities: Priority[] = ["highest", "high", "medium", "low", "lowest"];

type Fields = Pick<
  Issue,
  | "summary"
  | "description"
  | "type"
  | "priority"
  | "statusId"
  | "assigneeId"
  | "parentId"
  | "sprintId"
  | "storyPoints"
  | "dueOn"
  | "labels"
>;

function text(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value.trim() : "";
}

function parseFields(form: FormData, workspace: Workspace, issueId: string | null): Fields | string {
  const summary = text(form, "summary");
  if (!summary) return "Add a summary.";
  if (summary.length > 255) return "Keep the summary under 255 characters.";

  const type = text(form, "type") as IssueType;
  if (!issueTypes.includes(type)) return "Pick a type.";
  const priority = text(form, "priority") as Priority;
  if (!priorities.includes(priority)) return "Pick a priority.";

  const statusId = text(form, "statusId");
  if (!workspace.workflow.statuses.some((status) => status.id === statusId)) return "Pick a status.";

  const assigneeId = text(form, "assigneeId") || null;
  if (assigneeId && !workspace.users.some((user) => user.id === assigneeId)) return "Pick an assignee.";

  const parentId = text(form, "parentId") || null;
  if (parentId) {
    if (parentId === issueId) return "An issue can't be its own parent.";
    if (!workspace.issues.some((issue) => issue.id === parentId)) return "Pick a parent issue.";
  }

  const sprintId = text(form, "sprintId") || null;
  if (sprintId && !(workspace.sprints ?? []).some((sprint) => sprint.id === sprintId && sprint.state !== "closed")) {
    return "Pick an open sprint or the backlog.";
  }

  const pointsText = text(form, "storyPoints");
  const storyPoints = pointsText === "" ? null : Number(pointsText);
  if (storyPoints !== null && (!Number.isInteger(storyPoints) || storyPoints < 0 || storyPoints > 100)) {
    return "Story points must be a whole number from 0 to 100.";
  }

  const dueOn = text(form, "dueOn") || null;
  if (dueOn && !/^\d{4}-\d{2}-\d{2}$/.test(dueOn)) return "Use a valid due date.";

  // Keep the casing that was typed; drop repeats that differ only in case.
  const seen = new Set<string>();
  const labels = text(form, "labels")
    .split(",")
    .map((label) => label.trim())
    .filter((label) => {
      const folded = label.toLowerCase();
      if (!label || seen.has(folded)) return false;
      seen.add(folded);
      return true;
    });

  return {
    summary,
    description: text(form, "description"),
    type,
    priority,
    statusId,
    assigneeId,
    parentId,
    sprintId,
    storyPoints,
    dueOn,
    labels,
  };
}

async function loadEditable(slug: string, action: "issue.create" | "issue.edit") {
  const result = await getWorkspace(slug);
  if (!result) return "Workspace not found.";
  const member = currentMember(result.workspace);
  if (!member || !can(member.membership, action)) return "You don't have permission to do that.";
  return { workspace: result.workspace, member };
}

export async function createIssue(slug: string, state: IssueFormState, form: FormData): Promise<IssueFormState> {
  const loaded = await loadEditable(slug, "issue.create");
  if (typeof loaded === "string") return failed(state, form, loaded);
  const { workspace, member } = loaded;
  const fields = parseFields(form, workspace, null);
  if (typeof fields === "string") return failed(state, form, fields);

  const number = Math.max(0, ...workspace.issues.map((issue) => issue.number)) + 1;
  const now = new Date().toISOString();
  const issue: Issue = {
    ...fields,
    id: randomUUID(),
    number,
    key: formatIssueKey(workspace.project.key, number),
    reporterId: member.user.id,
    rank: Math.max(0, ...workspace.issues.map((item) => item.rank)) + 1,
    comments: [],
    createdAt: now,
    updatedAt: now,
    activity: [event(member.user.id, "created")],
    watcherIds: [member.user.id, ...(fields.assigneeId && fields.assigneeId !== member.user.id ? [fields.assigneeId] : [])],
  };

  await saveIssue(slug, issue);
  revalidatePath(`/w/${slug}`, "layout");
  redirect(`/w/${slug}/issues/${issue.key}`);
}

export async function updateIssue(
  slug: string,
  issueId: string,
  state: IssueFormState,
  form: FormData,
): Promise<IssueFormState> {
  const loaded = await loadEditable(slug, "issue.edit");
  if (typeof loaded === "string") return failed(state, form, loaded);
  const { workspace, member } = loaded;
  const existing = workspace.issues.find((issue) => issue.id === issueId);
  if (!existing) return failed(state, form, "That issue no longer exists.");
  const fields = parseFields(form, workspace, issueId);
  if (typeof fields === "string") return failed(state, form, fields);

  await saveIssue(slug, withChanges(workspace, existing, { ...existing, ...fields }, member.user.id));
  revalidatePath(`/w/${slug}`, "layout");
  redirect(`/w/${slug}/issues/${existing.key}`);
}

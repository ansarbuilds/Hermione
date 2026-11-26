"use server";

import { attempt } from "@/lib/attempt";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { can, formatIssueKey, type Issue, type Workspace } from "@hermione/domain";
import { event, withChanges } from "@/lib/activity";
import { mutateWorkspace } from "@/lib/local-store";
import { currentMember, getWorkspace } from "@/lib/workspace";

async function member(slug: string, action: "issue.transition" | "issue.create" | "board.manage") {
  const result = await getWorkspace(slug);
  if (!result) throw new Error("Workspace not found");
  const actor = currentMember(result.workspace);
  if (!actor || !can(actor.membership, action)) throw new Error("Not allowed");
  return actor;
}

/** Ranks for a column with `issueId` placed before `beforeId` (or last). Re-spaces when ranks collide. */
function placeInColumn(workspace: Workspace, issueId: string, statusId: string, beforeId: string | null) {
  const sprintId = workspace.sprint?.id ?? null;
  const column = workspace.issues
    .filter((issue) => issue.id !== issueId && issue.statusId === statusId && issue.sprintId === sprintId && !issue.archived)
    .sort((a, b) => a.rank - b.rank);
  const index = beforeId ? column.findIndex((issue) => issue.id === beforeId) : -1;
  const at = index < 0 ? column.length : index;
  const prev = column[at - 1]?.rank;
  const next = column[at]?.rank;
  let rank: number;
  if (prev === undefined && next === undefined) rank = 10;
  else if (prev === undefined) rank = next! - 10;
  else if (next === undefined) rank = prev + 10;
  else rank = (prev + next) / 2;
  if (prev !== undefined && next !== undefined && next - prev < 1e-6) {
    // Ranks got too close together: space the whole column out again.
    const ordered = [...column.slice(0, at), { id: issueId } as Issue, ...column.slice(at)];
    const ranks = new Map(ordered.map((issue, i) => [issue.id, (i + 1) * 10]));
    for (const issue of workspace.issues) if (ranks.has(issue.id)) issue.rank = ranks.get(issue.id)!;
    return ranks.get(issueId)!;
  }
  return rank;
}

async function moveIssueImpl(slug: string, issueId: string, statusId: string, beforeId: string | null = null) {
  const actor = await member(slug, "issue.transition");
  await mutateWorkspace(slug, (workspace) => {
    const index = workspace.issues.findIndex((item) => item.id === issueId);
    const issue = workspace.issues[index];
    if (!issue) throw new Error("Unknown issue");
    if (!workspace.workflow.statuses.some((status) => status.id === statusId)) throw new Error("Unknown status");
    const rank = placeInColumn(workspace, issueId, statusId, beforeId);
    const before = workspace.issues[index]!;
    workspace.issues[index] = withChanges(workspace, before, { ...before, statusId, rank }, actor.user.id);
  });
  revalidatePath(`/w/${slug}`, "layout");
}

async function quickCreateIssueImpl(slug: string, statusId: string, summary: string): Promise<string> {
  const actor = await member(slug, "issue.create");
  const text = summary.trim().slice(0, 255);
  if (!text) throw new Error("Add a summary.");
  let key = "";
  await mutateWorkspace(slug, (workspace) => {
    if (!workspace.workflow.statuses.some((status) => status.id === statusId)) throw new Error("Unknown status");
    const number = Math.max(0, ...workspace.issues.map((issue) => issue.number)) + 1;
    const now = new Date().toISOString();
    key = formatIssueKey(workspace.project.key, number);
    const issue: Issue = {
      id: randomUUID(),
      number,
      key,
      type: "task",
      summary: text,
      description: "",
      statusId,
      priority: "medium",
      reporterId: actor.user.id,
      assigneeId: null,
      parentId: null,
      sprintId: workspace.sprint?.id ?? null,
      storyPoints: null,
      rank: 0,
      dueOn: null,
      labels: [],
      comments: [],
      createdAt: now,
      updatedAt: now,
      activity: [event(actor.user.id, "created")],
      watcherIds: [actor.user.id],
    };
    workspace.issues.push(issue);
    issue.rank = placeInColumn(workspace, issue.id, statusId, null);
  });
  revalidatePath(`/w/${slug}`, "layout");
  return key;
}

async function setWipLimitImpl(slug: string, statusId: string, limit: number | null) {
  await member(slug, "board.manage");
  const value = limit === null || !Number.isFinite(limit) || limit <= 0 ? null : Math.min(99, Math.round(limit));
  await mutateWorkspace(slug, (workspace) => {
    const status = workspace.workflow.statuses.find((item) => item.id === statusId);
    if (status) status.wipLimit = value;
  });
  revalidatePath(`/w/${slug}`, "layout");
}

// Public actions: each returns { ok, value } or { ok: false, error }.
export async function moveIssue(...args: Parameters<typeof moveIssueImpl>) {
  return attempt(() => moveIssueImpl(...args));
}
export async function quickCreateIssue(...args: Parameters<typeof quickCreateIssueImpl>) {
  return attempt(() => quickCreateIssueImpl(...args));
}
export async function setWipLimit(...args: Parameters<typeof setWipLimitImpl>) {
  return attempt(() => setWipLimitImpl(...args));
}

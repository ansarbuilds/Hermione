import type { Goal, Workspace } from "@hermione/domain";
import { CoreError, type Ctx, invalid } from "./context";

/** Goals for a quarter, with the epics that count towards them (C28). */

export const quarterOf = (day: string) => `${day.slice(0, 4)}-Q${Math.floor((Number(day.slice(5, 7)) - 1) / 3) + 1}`;

export function saveGoal(workspace: Workspace, input: { id?: string; title: string; quarter: string; description?: string }, ctx: Ctx): string {
  const title = input.title.trim().slice(0, 160);
  if (!title) invalid("Say what the goal is.");
  if (!/^\d{4}-Q[1-4]$/.test(input.quarter)) invalid("Pick a quarter, like 2026-Q4.");
  const goals = workspace.goals ?? [];
  const description = (input.description ?? "").trim().slice(0, 1000);
  if (input.id) {
    const goal = goals.find((item) => item.id === input.id);
    if (!goal) throw new CoreError("That goal no longer exists.", "not_found");
    goal.title = title;
    goal.quarter = input.quarter;
    if (description) goal.description = description;
    else delete goal.description;
    return goal.id;
  }
  const goal: Goal = { id: ctx.id(), title, quarter: input.quarter, ...(description ? { description } : {}) };
  workspace.goals = [...goals, goal];
  return goal.id;
}

export function deleteGoal(workspace: Workspace, goalId: string) {
  workspace.goals = (workspace.goals ?? []).filter((goal) => goal.id !== goalId);
  for (const issue of workspace.issues) if (issue.goalId === goalId) delete issue.goalId;
}

export function linkGoal(workspace: Workspace, issueIds: string[], goalId: string | null) {
  if (goalId && !(workspace.goals ?? []).some((goal) => goal.id === goalId)) throw new CoreError("That goal no longer exists.", "not_found");
  for (const issue of workspace.issues) {
    if (!issueIds.includes(issue.id)) continue;
    if (issue.type !== "epic") invalid(`${issue.key} isn't an epic; only epics count towards goals.`);
    if (goalId) issue.goalId = goalId;
    else delete issue.goalId;
  }
}

/** Progress: done issues under the goal's epics, out of all of them. */
export function goalProgress(workspace: Workspace, goalId: string) {
  const done = new Set(workspace.workflow.statuses.filter((status) => status.category === "done").map((status) => status.id));
  const epics = workspace.issues.filter((issue) => issue.goalId === goalId && !issue.archived);
  const byParent = new Map<string, typeof workspace.issues>();
  for (const issue of workspace.issues) if (issue.parentId && !issue.archived) byParent.set(issue.parentId, [...(byParent.get(issue.parentId) ?? []), issue]);
  const under = (id: string, depth = 0): typeof workspace.issues => (depth > 5 ? [] : (byParent.get(id) ?? []).flatMap((child) => [child, ...under(child.id, depth + 1)]));
  const items = epics.map((epic) => {
    const all = under(epic.id);
    return { epic, total: all.length, done: all.filter((issue) => done.has(issue.statusId)).length, closed: done.has(epic.statusId) };
  });
  const total = items.reduce((sum, item) => sum + item.total, 0);
  const finished = items.reduce((sum, item) => sum + item.done, 0);
  return { epics: items, total, done: finished, percent: total ? Math.round((finished / total) * 100) : items.length && items.every((item) => item.closed) ? 100 : 0 };
}

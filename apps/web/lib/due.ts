import { currentMember } from "@hermione/core";
import type { Workspace } from "@hermione/domain";

export type DueItem = { id: string; key: string; summary: string; overdue: boolean };

/**
 * Open issues assigned to you (or to nobody) that are due on `today` or
 * earlier, across projects. The desktop app turns them into reminders.
 */
export function dueItems(workspaces: Workspace[], today = new Date().toISOString().slice(0, 10)): DueItem[] {
  const due: DueItem[] = [];
  for (const workspace of workspaces) {
    const me = currentMember(workspace);
    const done = new Set(workspace.workflow.statuses.filter((status) => status.category === "done").map((status) => status.id));
    for (const issue of workspace.issues) {
      if (issue.archived || done.has(issue.statusId) || !issue.dueOn || issue.dueOn > today) continue;
      if (me && issue.assigneeId && issue.assigneeId !== me.user.id) continue;
      due.push({ id: issue.id, key: issue.key, summary: issue.summary, overdue: issue.dueOn < today });
    }
  }
  return due;
}

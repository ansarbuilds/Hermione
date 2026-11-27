import type { Workspace } from "@hermione/domain";
import { toCsv } from "./csv";

// What "Export" writes, shared by the Node route (app/w/[workspace]/export)
// and the new app, which builds the file in the page.

export const today = () => new Date().toISOString().slice(0, 10);

export const backupFileName = () => `hermione-backup-${today()}.json`;
export const csvFileName = (slug: string) => `${slug}-issues-${today()}.csv`;
export const markdownFileName = (slug: string) => `${slug}-markdown-${today()}.zip`;

/** Every issue as one CSV row, with names instead of ids. */
export function issuesCsv(workspace: Workspace): string {
  const status = new Map(workspace.workflow.statuses.map((item) => [item.id, item.name]));
  const user = new Map(workspace.users.map((item) => [item.id, item.handle]));
  const key = new Map(workspace.issues.map((item) => [item.id, item.key]));
  const sprint = new Map((workspace.sprints ?? []).map((item) => [item.id, item.name]));
  return toCsv([
    ["key", "summary", "type", "status", "priority", "assignee", "reporter", "points", "labels", "sprint", "parent", "due", "created", "updated", "description"],
    ...workspace.issues.map((issue) => [
      issue.key,
      issue.summary,
      issue.type,
      status.get(issue.statusId) ?? "",
      issue.priority,
      issue.assigneeId ? (user.get(issue.assigneeId) ?? "") : "",
      user.get(issue.reporterId) ?? "",
      issue.storyPoints,
      issue.labels.join("; "),
      issue.sprintId ? (sprint.get(issue.sprintId) ?? "") : "",
      issue.parentId ? (key.get(issue.parentId) ?? "") : "",
      issue.dueOn,
      issue.createdAt,
      issue.updatedAt,
      issue.description,
    ]),
  ]);
}

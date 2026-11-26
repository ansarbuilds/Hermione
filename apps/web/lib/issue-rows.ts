import type { Issue, Workspace } from "@hermione/domain";
import type { IssueRow } from "@/components/issue-browser";

export function issueRows(workspace: Workspace, issues: Issue[]): IssueRow[] {
  const statuses = new Map(workspace.workflow.statuses.map((status) => [status.id, status]));
  const users = new Map(workspace.users.map((user) => [user.id, user.name]));
  const byId = new Map(workspace.issues.map((issue) => [issue.id, issue]));
  const sprints = new Map((workspace.sprints ?? []).map((sprint) => [sprint.id, sprint.name]));
  return issues.map((issue) => {
    const status = statuses.get(issue.statusId);
    return {
      id: issue.id,
      key: issue.key,
      number: issue.number,
      summary: issue.summary,
      type: issue.type,
      statusId: issue.statusId,
      statusKey: status?.key ?? "todo",
      statusName: status?.name ?? "Unknown",
      statusPosition: status?.position ?? 0,
      priority: issue.priority,
      assigneeId: issue.assigneeId,
      assigneeName: issue.assigneeId ? users.get(issue.assigneeId) ?? "Unknown" : null,
      parentKey: issue.parentId ? byId.get(issue.parentId)?.key ?? null : null,
      points: issue.storyPoints,
      labels: issue.labels,
      dueOn: issue.dueOn,
      done: status?.category === "done",
      archived: Boolean(issue.archived),
      rank: issue.rank,
      sprintName: issue.sprintId ? sprints.get(issue.sprintId) ?? null : null,
      updatedAt: issue.updatedAt,
    };
  });
}

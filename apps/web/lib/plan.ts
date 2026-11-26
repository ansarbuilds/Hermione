import type { Issue, Workspace } from "@hermione/domain";
import type { PlanIssue } from "@/components/sprint-planner";

export function planIssue(workspace: Workspace, issue: Issue): PlanIssue {
  const status = workspace.workflow.statuses.find((item) => item.id === issue.statusId);
  return {
    id: issue.id,
    key: issue.key,
    summary: issue.summary,
    type: issue.type,
    priority: issue.priority,
    points: issue.storyPoints,
    assigneeName: issue.assigneeId ? workspace.users.find((user) => user.id === issue.assigneeId)?.name ?? null : null,
    done: status?.category === "done",
    statusKey: status?.key ?? "todo",
  };
}

import type { Workspace } from "@hermione/domain";

export function issueFormOptions(workspace: Workspace, excludeIssueId?: string) {
  return {
    statuses: [...workspace.workflow.statuses]
      .sort((a, b) => a.position - b.position)
      .map((status) => ({ id: status.id, label: status.name, key: status.key })),
    users: workspace.users.map((user) => ({ id: user.id, label: user.name })),
    parents: workspace.issues
      .filter((issue) => issue.id !== excludeIssueId)
      .sort((a, b) => a.number - b.number)
      .map((issue) => ({ id: issue.id, label: `${issue.key} ${issue.summary}` })),
    sprint: workspace.sprint ? { id: workspace.sprint.id, label: workspace.sprint.name } : null,
    sprints: (workspace.sprints ?? [])
      .filter((sprint) => sprint.state !== "closed")
      .map((sprint) => ({ id: sprint.id, label: sprint.state === "active" ? `${sprint.name} (active)` : sprint.name })),
  };
}

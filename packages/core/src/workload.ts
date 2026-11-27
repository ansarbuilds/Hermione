import type { Workspace } from "@hermione/domain";

export type WorkloadCell = { points: number; issues: number; unestimated: number };
export type WorkloadRow = { userId: string | null; name: string; cells: Record<string, WorkloadCell>; usual: number | null };

/**
 * Points per person per sprint (C13), for the active and planned sprints.
 * `usual` is what the person finished per closed sprint on average, so a cell
 * well above it reads as overload. Unassigned work is its own row.
 */
export function workload(workspace: Workspace): { sprints: { id: string; name: string; state: string }[]; rows: WorkloadRow[] } {
  const sprints = (workspace.sprints ?? []).filter((sprint) => sprint.state !== "closed").sort((a, b) => (a.state === "active" ? -1 : b.state === "active" ? 1 : a.startsOn.localeCompare(b.startsOn)));
  const closed = (workspace.sprints ?? []).filter((sprint) => sprint.state === "closed" && sprint.report);
  const byId = new Map(workspace.issues.map((issue) => [issue.id, issue]));
  const usual = (userId: string) => {
    if (!closed.length) return null;
    const total = closed.reduce((sum, sprint) => sum + sprint.report!.completedIssueIds.reduce((inner, id) => inner + (byId.get(id)?.assigneeId === userId ? (byId.get(id)?.storyPoints ?? 0) : 0), 0), 0);
    return Math.round((total / closed.length) * 10) / 10;
  };
  const done = new Set(workspace.workflow.statuses.filter((status) => status.category === "done").map((status) => status.id));
  const rows = new Map<string | null, WorkloadRow>();
  const rowFor = (userId: string | null) => {
    let row = rows.get(userId);
    if (!row) {
      row = { userId, name: userId ? (workspace.users.find((user) => user.id === userId)?.name ?? "Someone") : "Unassigned", cells: {}, usual: userId ? usual(userId) : null };
      rows.set(userId, row);
    }
    return row;
  };
  for (const member of workspace.memberships) if (member.projectRole !== "viewer") rowFor(member.userId);
  const ids = new Set(sprints.map((sprint) => sprint.id));
  for (const issue of workspace.issues) {
    if (issue.archived || !issue.sprintId || !ids.has(issue.sprintId) || issue.type === "epic" || done.has(issue.statusId)) continue;
    const row = rowFor(issue.assigneeId);
    const cell = (row.cells[issue.sprintId] ??= { points: 0, issues: 0, unestimated: 0 });
    cell.points += issue.storyPoints ?? 0;
    cell.issues += 1;
    if (issue.storyPoints == null) cell.unestimated += 1;
  }
  const list = [...rows.values()].sort((a, b) => (a.userId === null ? 1 : b.userId === null ? -1 : a.name.localeCompare(b.name)));
  return { sprints: sprints.map((sprint) => ({ id: sprint.id, name: sprint.name, state: sprint.state })), rows: list };
}

/** Over when more than a fifth above what they usually finish (or 13+ points with no history). */
export const overloaded = (cell: WorkloadCell | undefined, usual: number | null) => Boolean(cell && (usual ? cell.points > usual * 1.2 : cell.points >= 13));

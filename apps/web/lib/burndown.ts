import type { Issue, Sprint, Workspace } from "@hermione/domain";

export type BurnPoint = { date: string; ideal: number; remaining: number | null };

const day = 86400000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const utc = (d: string) => Date.parse(`${d}T00:00:00Z`);

/**
 * When each issue reached a done status: the last recorded move into one,
 * or its last update when it is done but the move predates history.
 */
function doneAt(issue: Issue, doneNames: Set<string>, doneIds: Set<string>): string | null {
  if (!doneIds.has(issue.statusId)) return null;
  const moves = (issue.activity ?? []).filter((entry) => entry.field === "statusId" && entry.to && doneNames.has(entry.to));
  return (moves[moves.length - 1]?.at ?? issue.updatedAt).slice(0, 10);
}

export function burndown(workspace: Workspace, sprint: Sprint, today = iso(Date.now())): BurnPoint[] {
  const done = workspace.workflow.statuses.filter((status) => status.category === "done");
  const doneNames = new Set(done.map((status) => status.name));
  const doneIds = new Set(done.map((status) => status.id));
  const ids = sprint.state === "closed" && sprint.report
    ? new Set([...sprint.report.completedIssueIds, ...sprint.report.carriedIssueIds])
    : null;
  const issues = workspace.issues.filter((issue) => (ids ? ids.has(issue.id) : issue.sprintId === sprint.id) && !issue.archived);
  const total = issues.reduce((sum, issue) => sum + (issue.storyPoints ?? 0), 0);
  const finished = issues.map((issue) => ({ points: issue.storyPoints ?? 0, at: doneAt(issue, doneNames, doneIds) }));
  const start = utc(sprint.startsOn);
  const end = utc(sprint.endsOn);
  const span = Math.max(1, Math.round((end - start) / day));
  const last = sprint.state === "closed" ? sprint.endsOn : today;
  const points: BurnPoint[] = [];
  for (let t = start, i = 0; t <= end; t += day, i += 1) {
    const date = iso(t);
    const burned = finished.filter((item) => item.at && item.at <= date).reduce((sum, item) => sum + item.points, 0);
    points.push({
      date,
      ideal: Math.round((total - (total * i) / span) * 10) / 10,
      remaining: date <= last ? total - burned : null,
    });
  }
  return points;
}

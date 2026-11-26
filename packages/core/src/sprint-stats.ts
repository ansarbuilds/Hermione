import { boardColumns, type Workspace } from "@hermione/domain";

export interface SprintStats {
  issues: number;
  done: number;
  points: number;
  donePoints: number;
  /** Share of the sprint's points that are done, 0 to 1. Falls back to issue count when nothing is estimated. */
  progress: number;
  daysLeft: number | null;
  /** Share of the sprint's calendar time that has passed, 0 to 1. */
  elapsed: number | null;
}

const day = 24 * 60 * 60 * 1000;

function utc(iso: string): number {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return Date.UTC(y, (m ?? 1) - 1, d ?? 1);
}

export function sprintStats(workspace: Workspace, now = new Date()): SprintStats {
  const columns = boardColumns(workspace);
  const all = columns.flatMap((column) => column.issues);
  const doneIssues = columns.filter((column) => column.status.category === "done").flatMap((column) => column.issues);
  const points = all.reduce((sum, issue) => sum + (issue.storyPoints ?? 0), 0);
  const donePoints = doneIssues.reduce((sum, issue) => sum + (issue.storyPoints ?? 0), 0);
  const progress = points > 0 ? donePoints / points : all.length > 0 ? doneIssues.length / all.length : 0;

  let daysLeft: number | null = null;
  let elapsed: number | null = null;
  if (workspace.sprint) {
    const start = utc(workspace.sprint.startsOn);
    const end = utc(workspace.sprint.endsOn) + day;
    const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    daysLeft = Math.max(0, Math.round((end - today) / day));
    elapsed = Math.min(1, Math.max(0, (today - start) / (end - start)));
  }

  return { issues: all.length, done: doneIssues.length, points, donePoints, progress, daysLeft, elapsed };
}

import { EmptyArt } from "@/components/illustrations";
import Link from "next/link";
import { backlogIssues, boardColumns, can, labelColor } from "@hermione/domain";
import { IssuePeek } from "@/components/issue-peek";
import { epicOf } from "@/lib/epics";
import { BacklogPanel } from "@/components/backlog-panel";
import { Board, type BoardCard } from "@/components/board";
import { formatDay } from "@/lib/format";
import { currentMember } from "@hermione/core";
import type { Issue, Workspace } from "@hermione/domain";
import { sprintStats } from "@/lib/sprint";
import { Icon } from "@/components/icons";
import { Avatar } from "@/components/avatar";


/** The sprint board. Shared by the Next.js and Vite apps. */
export function BoardView({ workspace, canSave, peek }: { workspace: Workspace; canSave: boolean; peek?: string }) {
  const base = `/w/${workspace.slug}`;
  const users = new Map(workspace.users.map((user) => [user.id, user.name]));
  const byId = new Map(workspace.issues.map((issue) => [issue.id, issue]));
  const me = currentMember(workspace);
  const peeked = peek ? workspace.issues.find((issue) => issue.key === peek) : undefined;
  const toCard = (issue: Issue): BoardCard => ({
    id: issue.id,
    key: issue.key,
    summary: issue.summary,
    type: issue.type,
    priority: issue.priority,
    storyPoints: issue.storyPoints,
    statusId: issue.statusId,
    rank: issue.rank,
    assigneeId: issue.assigneeId,
    assigneeName: issue.assigneeId ? users.get(issue.assigneeId) ?? null : null,
    labels: issue.labels,
    dueOn: issue.dueOn,
    ...(() => {
      const epic = epicOf(issue, byId);
      return { epicId: epic?.id ?? null, epicLabel: epic ? epic.summary : null };
    })(),
  });
  const columns = boardColumns(workspace).map((column) => ({
    status: column.status,
    issues: column.issues.map(toCard),
  }));
  // Everything no sprint has claimed, ranked, so the board can offer it up.
  const backlog = backlogIssues(workspace).map(toCard);

  const stats = sprintStats(workspace);
  const percent = Math.round(stats.progress * 100);
  const assignees = Array.from(
    new Set(columns.flatMap((column) => column.issues.map((issue) => issue.assigneeName)).filter(Boolean)),
  ) as string[];

  return (
    <section className="page page-fill page-board">
      <header className="page-header board-header">
        <div>
          <p className="eyebrow">
            <Icon name="target" size={13} />
            {workspace.sprint ? "Active sprint" : "Board"}
          </p>
          <h1>{workspace.sprint?.name ?? "No active sprint"}</h1>
          {workspace.sprint ? <p className="lede">{workspace.sprint.goal}</p> : null}
        </div>
        {workspace.sprint ? (
          <div className="sprint-stats">
            {assignees.length > 0 ? (
              <ul className="avatar-stack" aria-label="People on this sprint">
                {assignees.map((name) => (
                  <li key={name}>
                    <Avatar name={name} size={28} />
                  </li>
                ))}
              </ul>
            ) : null}
            <div className="stat">
              <span className="stat-label">
                <Icon name="calendar" size={13} />
                Dates
              </span>
              <span className="stat-value dates">
                {formatDay(workspace.sprint.startsOn)} – {formatDay(workspace.sprint.endsOn)}
              </span>
            </div>
            <div className="stat">
              <span className="stat-label">
                <Icon name="clock" size={13} />
                Remaining
              </span>
              <span className="stat-value">
                {stats.daysLeft === 0 ? "Ends today" : `${stats.daysLeft} ${stats.daysLeft === 1 ? "day" : "days"}`}
              </span>
            </div>
            <div className="stat stat-ring">
              <svg viewBox="0 0 36 36" width="40" height="40" aria-hidden="true">
                <circle cx="18" cy="18" r="15" className="ring-track" />
                <circle
                  cx="18"
                  cy="18"
                  r="15"
                  className="ring-value"
                  pathLength={100}
                  strokeDasharray={`${percent} 100`}
                />
              </svg>
              <span>
                <span className="stat-label">Done</span>
                <span className="stat-value">
                  {stats.donePoints}/{stats.points} pts
                </span>
              </span>
              <span className="sr-only">{percent} percent of points done</span>
            </div>
          </div>
        ) : null}
      </header>
      {!workspace.sprint ? (
        <div className="empty-state board-empty">
          <EmptyArt kind="board" />
          <strong>No sprint is running.</strong>
          <p>The board shows the active sprint. Plan one from the backlog and start it.</p>
          <Link href={`${base}/sprints`} className="button">
            Go to Sprints
            <Icon name="arrow-right" size={14} />
          </Link>
        </div>
      ) : (
      <Board
        columns={columns}
        basePath={base}
        workspaceSlug={workspace.slug}
        canSave={canSave}
        canManage={Boolean(me && can(me.membership, "board.manage"))}
        users={workspace.users.map((user) => ({ id: user.id, name: user.name }))}
        meId={me?.user.id ?? null}
        views={(workspace.savedViews ?? []).filter((view) => view.page === "board")}
        labelColors={Object.fromEntries([...new Set(workspace.issues.flatMap((issue) => issue.labels))].map((name) => [name.toLowerCase(), labelColor(name, workspace)]))}
      />
      )}
      <BacklogPanel
        slug={workspace.slug}
        basePath={base}
        sprint={workspace.sprint ? { id: workspace.sprint.id, name: workspace.sprint.name } : null}
        issues={backlog}
        statuses={workspace.workflow.statuses}
        canSave={canSave}
      />
      {peeked ? <IssuePeek issue={peeked} workspace={workspace} closeHref={`${base}/board`} /> : null}
    </section>
  );
}

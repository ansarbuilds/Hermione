import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { boardColumns } from "@hermione/domain";
import { Board, type BoardCard } from "@/components/board";
import { formatDay } from "@/lib/format";
import { getWorkspace } from "@/lib/workspace";
import { sprintStats } from "@/lib/sprint";
import { Icon } from "@/components/icons";
import { Avatar } from "@/components/avatar";

export const metadata: Metadata = { title: "Board" };

export default async function BoardPage({
  params,
}: {
  params: Promise<{ workspace: string }>;
}) {
  const { workspace: slug } = await params;
  const result = await getWorkspace(slug);
  if (!result) notFound();
  const { workspace, source } = result;
  const base = `/w/${workspace.slug}`;
  const users = new Map(workspace.users.map((user) => [user.id, user.name]));
  const columns = boardColumns(workspace).map((column) => ({
    status: column.status,
    issues: column.issues.map(
      (issue): BoardCard => ({
        id: issue.id,
        key: issue.key,
        summary: issue.summary,
        type: issue.type,
        priority: issue.priority,
        storyPoints: issue.storyPoints,
        statusId: issue.statusId,
        assigneeName: issue.assigneeId ? users.get(issue.assigneeId) ?? null : null,
        labels: issue.labels,
      }),
    ),
  }));

  const stats = sprintStats(workspace);
  const percent = Math.round(stats.progress * 100);
  const assignees = Array.from(
    new Set(columns.flatMap((column) => column.issues.map((issue) => issue.assigneeName)).filter(Boolean)),
  ) as string[];

  return (
    <section className="page page-fill">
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
      <Board
        columns={columns}
        basePath={base}
        workspaceSlug={workspace.slug}
        canSave={source === "local"}
      />
    </section>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { backlogIssues, can, compareRank } from "@hermione/domain";
import { BurndownChart, VelocityChart } from "@/components/charts";
import { Icon } from "@/components/icons";
import { SprintPlanner } from "@/components/sprint-planner";
import { burndown } from "@/lib/burndown";
import { formatDay } from "@/lib/format";
import { planIssue } from "@/lib/plan";
import { sprintStats } from "@/lib/sprint";
import { currentMember, getWorkspace } from "@/lib/workspace";

export const metadata: Metadata = { title: "Sprints" };

export default async function SprintsPage({ params }: { params: Promise<{ workspace: string }> }) {
  const { workspace: slug } = await params;
  const result = await getWorkspace(slug);
  if (!result) notFound();
  const { workspace } = result;
  const me = currentMember(workspace);
  const sprints = workspace.sprints ?? [];
  const active = sprints.find((sprint) => sprint.state === "active") ?? null;
  const open = sprints
    .filter((sprint) => sprint.state !== "closed")
    .sort((a, b) => (a.state === "active" ? -1 : b.state === "active" ? 1 : a.startsOn.localeCompare(b.startsOn)));
  const closed = sprints.filter((sprint) => sprint.state === "closed").sort((a, b) => a.endsOn.localeCompare(b.endsOn));
  const stats = sprintStats(workspace);

  return (
    <section className="page">
      <header className="page-header">
        <div>
          <p className="eyebrow">
            <Icon name="target" size={13} />
            Planning
          </p>
          <h1>Sprints</h1>
          <p className="lede">Plan the next sprint by dragging issues in from the backlog. Start it when it's ready; complete it to see what landed.</p>
        </div>
      </header>

      {active ? (
        <section className="dash-card">
          <header className="dash-head">
            <div>
              <h2>{active.name} burndown</h2>
              <p className="muted">
                {formatDay(active.startsOn)} – {formatDay(active.endsOn)} · {stats.donePoints} of {stats.points} points done ·{" "}
                {stats.daysLeft === 0 ? "ends today" : `${stats.daysLeft} days left`}
              </p>
            </div>
            <Link href={`/w/${workspace.slug}/board`} className="button button-sm button-ghost">
              <Icon name="board" size={14} /> Board
            </Link>
          </header>
          <BurndownChart points={burndown(workspace, active)} />
        </section>
      ) : null}

      <SprintPlanner
        slug={workspace.slug}
        canManage={Boolean(me && can(me.membership, "board.manage"))}
        canEdit={Boolean(me && can(me.membership, "issue.edit"))}
        backlog={backlogIssues(workspace).map((issue) => planIssue(workspace, issue))}
        sprints={open.map((sprint) => ({
          id: sprint.id,
          name: sprint.name,
          goal: sprint.goal,
          state: sprint.state as "active" | "future",
          startsOn: sprint.startsOn,
          endsOn: sprint.endsOn,
          issues: workspace.issues
            .filter((issue) => issue.sprintId === sprint.id && !issue.archived)
            .sort((a, b) => compareRank(a.rank, b.rank))
            .map((issue) => planIssue(workspace, issue)),
        }))}
      />

      <div className="dash-grid">
        <section className="dash-card">
          <header className="dash-head">
            <h2>Velocity</h2>
          </header>
          <VelocityChart
            sprints={closed.map((sprint) => ({
              name: sprint.name,
              committed: sprint.report?.committedPoints ?? 0,
              completed: sprint.report?.completedPoints ?? 0,
            }))}
          />
        </section>
        <section className="dash-card">
          <header className="dash-head">
            <h2>Completed sprints</h2>
          </header>
          {closed.length ? (
            <ul className="plain-list">
              {[...closed].reverse().map((sprint) => (
                <li key={sprint.id}>
                  <Link href={`/w/${workspace.slug}/sprints/${sprint.id}`}>
                    <strong>{sprint.name}</strong>
                    <span className="muted">
                      {formatDay(sprint.startsOn)} – {formatDay(sprint.endsOn)} · {sprint.report?.completedPoints ?? 0}/{sprint.report?.committedPoints ?? 0} pts
                    </span>
                    <Icon name="chevron-right" size={14} />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">No completed sprints yet. Each one leaves a report here.</p>
          )}
        </section>
      </div>
    </section>
  );
}

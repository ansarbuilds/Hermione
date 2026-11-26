import Link from "next/link";
import { notFound } from "next/navigation";
import { BurndownChart } from "@/components/charts";
import { Icon, TypeIcon } from "@/components/icons";
import { burndown } from "@/lib/burndown";
import { formatDay, formatTimestamp } from "@/lib/format";
import type { Workspace } from "@hermione/domain";

/** Shared by the Next.js page and the Vite app. */
export function SprintReportView({ workspace, sprintId: id }: { workspace: Workspace; sprintId: string }) {
  const sprint = workspace.sprints?.find((item) => item.id === id);
  if (!sprint) notFound();
  const byId = new Map(workspace.issues.map((issue) => [issue.id, issue]));
  const report = sprint.report;
  const list = (ids: string[]) => ids.map((issueId) => byId.get(issueId)).filter((issue): issue is NonNullable<typeof issue> => Boolean(issue));
  const completed = list(report?.completedIssueIds ?? []);
  const carried = list(report?.carriedIssueIds ?? []);
  const rate = report && report.committedPoints ? Math.round((report.completedPoints / report.committedPoints) * 100) : 0;

  return (
    <section className="page">
      <header className="page-header">
        <div>
          <p className="crumbs">
            <Link href={`/w/${workspace.slug}/sprints`}>Sprints</Link>
          </p>
          <h1>{sprint.name}</h1>
          <p className="lede">
            {formatDay(sprint.startsOn)} – {formatDay(sprint.endsOn)}
            {sprint.completedAt ? ` · completed ${formatTimestamp(sprint.completedAt)}` : ""}
            {sprint.goal ? ` · ${sprint.goal}` : ""}
          </p>
        </div>
      </header>
      {report ? (
        <div className="stat-tiles">
          <div className="stat-tile"><span className="stat-label">Committed</span><strong>{report.committedPoints} pts</strong></div>
          <div className="stat-tile"><span className="stat-label">Completed</span><strong>{report.completedPoints} pts</strong></div>
          <div className="stat-tile"><span className="stat-label">Landed</span><strong>{rate}%</strong></div>
          <div className="stat-tile"><span className="stat-label">Carried over</span><strong>{carried.length} issues</strong></div>
        </div>
      ) : null}
      <section className="dash-card">
        <header className="dash-head"><h2>Burndown</h2></header>
        <BurndownChart points={burndown(workspace, sprint)} />
      </section>
      <div className="dash-grid">
        {[
          { title: "Completed", items: completed, icon: "check" as const },
          { title: "Not finished", items: carried, icon: "arrow-right" as const },
        ].map((group) => (
          <section key={group.title} className="dash-card">
            <header className="dash-head">
              <h2><Icon name={group.icon} size={15} /> {group.title}</h2>
            </header>
            {group.items.length ? (
              <ul className="checklist">
                {group.items.map((issue) => (
                  <li key={issue.id}>
                    <TypeIcon type={issue.type} size={14} />
                    <Link className="mono" href={`/w/${workspace.slug}/issues/${issue.key}`}>{issue.key}</Link>
                    <span className="checklist-text">{issue.summary}</span>
                    <span className="points">{issue.storyPoints ?? "–"}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">None.</p>
            )}
          </section>
        ))}
      </div>
    </section>
  );
}

import { localDay, projectSummary } from "@hermione/core";
import type { Workspace } from "@hermione/domain";
import Link from "next/link";
import { Icon } from "@/components/icons";
import { ProjectBadge } from "@/components/project-badge";
import { formatDay, formatTimestamp } from "@/lib/format";

/** Every project at a glance (C29). Shared by the Next.js page and the Vite app. */
export function PortfolioView({ projects }: { workspace: Workspace; projects: Workspace[] }) {
  const today = localDay();
  const rows = projects.map((project) => projectSummary(project, today));
  const active = rows.filter((row) => !row.archived);
  const archived = rows.filter((row) => row.archived);
  const total = (pick: (row: (typeof rows)[number]) => number) => active.reduce((sum, row) => sum + pick(row), 0);
  const card = (row: (typeof rows)[number]) => {
    const percent = row.sprint && row.sprint.total ? Math.round((row.sprint.done / row.sprint.total) * 100) : 0;
    return (
      <li key={row.slug} className="portfolio-card" data-archived={row.archived || undefined}>
        <Link href={`/w/${row.slug}`} className="portfolio-title">
          <ProjectBadge project={row} />
          <span>
            <strong>{row.name}</strong>
            <span className="muted mono">{row.key}</span>
          </span>
        </Link>
        <dl className="portfolio-stats">
          <div>
            <dt>Open</dt>
            <dd>{row.open}</dd>
          </div>
          <div>
            <dt>Yours</dt>
            <dd>{row.mine}</dd>
          </div>
          <div data-alert={row.overdue ? true : undefined}>
            <dt>Overdue</dt>
            <dd>{row.overdue}</dd>
          </div>
          <div>
            <dt>Done</dt>
            <dd>{row.done}</dd>
          </div>
        </dl>
        {row.sprint ? (
          <div className="portfolio-sprint">
            <span>
              <Icon name="target" size={13} /> {row.sprint.name} · {row.sprint.done} of {row.sprint.total} pts · ends {formatDay(row.sprint.endsOn)}
            </span>
            <span className="progress" role="img" aria-label={`${percent}% of the sprint done`}>
              <span style={{ width: `${percent}%` }} />
            </span>
          </div>
        ) : (
          <p className="muted portfolio-sprint">No sprint running.</p>
        )}
        <p className="muted portfolio-foot">
          {row.nextRelease ? (
            <>
              <Icon name="flag" size={12} /> {row.nextRelease.name}
              {row.nextRelease.on ? ` · ${formatDay(row.nextRelease.on)}` : ""}
            </>
          ) : (
            "No release planned"
          )}
          {row.updatedAt ? <> · updated {formatTimestamp(row.updatedAt)}</> : null}
        </p>
      </li>
    );
  };
  return (
    <section className="page">
      <header className="page-header">
        <div>
          <p className="eyebrow">
            <Icon name="layers" size={13} />
            {active.length} project{active.length === 1 ? "" : "s"}
          </p>
          <h1>All projects</h1>
          <p className="lede">
            {total((row) => row.open)} open issues, {total((row) => row.mine)} of them yours{total((row) => row.overdue) ? `, ${total((row) => row.overdue)} overdue` : ""}.
          </p>
        </div>
        <div className="page-actions">
          <Link className="button" href="/new">
            <Icon name="plus" size={15} /> New project
          </Link>
        </div>
      </header>
      <ul className="portfolio">{active.map(card)}</ul>
      {archived.length ? (
        <details className="portfolio-archived">
          <summary>Archived ({archived.length})</summary>
          <ul className="portfolio">{archived.map(card)}</ul>
        </details>
      ) : null}
    </section>
  );
}

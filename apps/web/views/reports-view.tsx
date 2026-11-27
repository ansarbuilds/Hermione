import Link from "next/link";
import { createdVsResolved, cumulativeFlow, flowTimes, localDay, median } from "@hermione/core";
import type { Workspace } from "@hermione/domain";
import { CreatedResolvedChart, CumulativeFlowChart } from "@/components/charts";
import { Icon } from "@/components/icons";

const RANGES = [14, 30, 90, 180] as const;
const DAY = 86_400_000;

const days = (value: number | null) => (value === null ? "–" : value < 1 ? "<1 day" : `${value} ${value === 1 ? "day" : "days"}`);

/** Cycle time, lead time, cumulative flow, created vs resolved (C40). Shared by the Next.js page and the Vite app. */
export function ReportsView({ workspace, range }: { workspace: Workspace; range?: string }) {
  const base = `/w/${workspace.slug}`;
  const span = RANGES.find((value) => String(value) === range) ?? 30;
  const to = localDay();
  const from = new Date(Date.parse(`${to}T00:00:00Z`) - (span - 1) * DAY).toISOString().slice(0, 10);
  const times = flowTimes(workspace, from, to);
  const cycle = median(times.flatMap((item) => (item.cycleDays === null ? [] : [item.cycleDays])));
  const lead = median(times.map((item) => item.leadDays));
  const slowest = [...times].sort((a, b) => (b.cycleDays ?? b.leadDays) - (a.cycleDays ?? a.leadDays)).slice(0, 5);
  const weeks = createdVsResolved(workspace, from, to);
  const opened = weeks.reduce((sum, week) => sum + week.created, 0);

  return (
    <section className="page">
      <header className="page-header">
        <div>
          <p className="eyebrow">
            <Icon name="layers" size={13} />
            Planning
          </p>
          <h1>Reports</h1>
          <p className="lede">How long work takes and how it flows, worked out from each issue's history.</p>
        </div>
        <nav className="report-range" aria-label="Time range">
          {RANGES.map((value) => (
            <Link key={value} href={`${base}/reports?range=${value}`} className="chip" aria-current={value === span ? "page" : undefined}>
              {value} days
            </Link>
          ))}
        </nav>
      </header>

      <div className="report-stats">
        <div className="report-stat">
          <strong>{days(cycle)}</strong>
          <span>Median cycle time, from started to done</span>
        </div>
        <div className="report-stat">
          <strong>{days(lead)}</strong>
          <span>Median lead time, from created to done</span>
        </div>
        <div className="report-stat">
          <strong>{times.length}</strong>
          <span>Issues finished in {span} days</span>
        </div>
        <div className="report-stat">
          <strong>{opened}</strong>
          <span>Issues opened in {span} days</span>
        </div>
      </div>

      <section className="panel-section" aria-labelledby="flow-title">
        <h2 id="flow-title" className="section-title">Cumulative flow</h2>
        <p className="muted">A widening middle band means work is starting faster than it finishes.</p>
        <CumulativeFlowChart days={cumulativeFlow(workspace, from, to)} />
      </section>

      <section className="panel-section" aria-labelledby="created-title">
        <h2 id="created-title" className="section-title">Created vs resolved</h2>
        <CreatedResolvedChart weeks={weeks} />
      </section>

      <section className="panel-section" aria-labelledby="slowest-title">
        <h2 id="slowest-title" className="section-title">Took the longest</h2>
        {slowest.length ? (
          <div className="md-table">
            <table>
              <thead>
                <tr>
                  <th scope="col">Issue</th>
                  <th scope="col">Finished</th>
                  <th scope="col">Cycle time</th>
                  <th scope="col">Lead time</th>
                </tr>
              </thead>
              <tbody>
                {slowest.map((item) => (
                  <tr key={item.key}>
                    <td>
                      <Link href={`${base}/issues/${item.key}`}>
                        <span className="mono">{item.key}</span> {item.summary}
                      </Link>
                    </td>
                    <td>{item.doneOn}</td>
                    <td>{days(item.cycleDays)}</td>
                    <td>{days(item.leadDays)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="muted">Nothing was finished in this time.</p>
        )}
      </section>
    </section>
  );
}

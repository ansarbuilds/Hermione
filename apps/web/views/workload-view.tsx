import { overloaded, workload } from "@hermione/core";
import type { Workspace } from "@hermione/domain";
import Link from "next/link";
import { Icon } from "@/components/icons";

/** Points per person per sprint (C13). Shared by the Next.js page and the Vite app. */
export function WorkloadView({ workspace }: { workspace: Workspace }) {
  const { sprints, rows } = workload(workspace);
  const base = `/w/${workspace.slug}`;
  return (
    <section className="page">
      <header className="page-header">
        <div>
          <p className="eyebrow">
            <Icon name="users" size={13} />
            Planning
          </p>
          <h1>Workload</h1>
          <p className="lede">Open points per person in the running and planned sprints. A cell turns red when someone has more than they usually finish in a sprint.</p>
        </div>
      </header>
      {sprints.length === 0 ? (
        <div className="empty-state">
          <strong>No sprints planned.</strong>
          <p>
            Plan one on the <Link href={`${base}/sprints`}>Sprints</Link> page to see who has what.
          </p>
        </div>
      ) : (
        <div className="table-scroll" role="region" aria-label="Workload" tabIndex={0}>
          <table className="grid-table workload">
            <thead>
              <tr>
                <th scope="col">Person</th>
                <th scope="col">Usually finishes</th>
                {sprints.map((sprint) => (
                  <th key={sprint.id} scope="col">
                    {sprint.name}
                    {sprint.state === "active" ? <span className="muted"> · active</span> : null}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.userId ?? "none"}>
                  <th scope="row">{row.name}</th>
                  <td className="muted">{row.usual === null ? "–" : `${row.usual} pts`}</td>
                  {sprints.map((sprint) => {
                    const cell = row.cells[sprint.id];
                    const over = row.userId !== null && overloaded(cell, row.usual);
                    const href = `${base}/issues?assignee=${row.userId ?? "none"}&q=${encodeURIComponent(`sprint:"${sprint.name}" is:open`)}`;
                    return (
                      <td key={sprint.id} data-over={over || undefined}>
                        {cell ? (
                          <Link href={href} className="workload-cell">
                            <strong>{cell.points} pts</strong>
                            <span className="muted">
                              {cell.issues} issue{cell.issues === 1 ? "" : "s"}
                              {cell.unestimated ? `, ${cell.unestimated} unestimated` : ""}
                            </span>
                            {over ? <span className="workload-over">Over</span> : null}
                          </Link>
                        ) : (
                          <span className="muted">–</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

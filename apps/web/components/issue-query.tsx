import Link from "next/link";
import { localDay, matchesFilter, parseFilter } from "@hermione/core";
import type { Workspace } from "@hermione/domain";
import { issueRows } from "@/lib/issue-rows";
import { Icon } from "./icons";

const LIMIT = 25;

/** A live issue list inside a page (C31): "/issues status:open label:web", using the issue list's filter words. */
export function IssueQuery({ workspace, query, meId }: { workspace: Workspace; query: string; meId: string | null }) {
  const base = `/w/${workspace.slug}`;
  const filter = parseFilter(query);
  const context = {
    meId,
    today: localDay(),
    currentSprint: workspace.sprint?.name ?? null,
    handles: Object.fromEntries(workspace.users.map((user) => [user.id, user.handle])),
  };
  const rows = issueRows(workspace, workspace.issues)
    .filter((row) => !row.archived && matchesFilter(row, filter, context))
    .sort((a, b) => a.statusPosition - b.statusPosition || a.number - b.number);
  const shown = rows.slice(0, LIMIT);
  const label = query ? `Issues: ${query}` : "All issues";
  return (
    <figure className="issue-query" aria-label={label}>
      <figcaption>
        <Icon name="issues" size={14} />
        <span className="mono">{query || "all issues"}</span>
        <span className="count">{rows.length}</span>
        <Link href={`${base}/issues?q=${encodeURIComponent(query)}`}>Open in Issues</Link>
      </figcaption>
      {filter.problems.length ? <p className="issue-query-problem">{filter.problems.join(" ")}</p> : null}
      {shown.length ? (
        <ul>
          {shown.map((row) => (
            <li key={row.id} data-done={row.done || undefined}>
              <span className="dot" data-status={row.statusKey} aria-hidden="true" />
              <Link href={`${base}/issues/${row.key}`}>
                <span className="mono">{row.key}</span> {row.summary}
              </Link>
              <span className="muted">
                {row.statusName}
                {row.assigneeName ? ` · ${row.assigneeName}` : ""}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">No issues match right now.</p>
      )}
      {rows.length > LIMIT ? <p className="muted">And {rows.length - LIMIT} more.</p> : null}
    </figure>
  );
}

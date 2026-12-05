"use client";

import type { EpicSummary } from "@hermione/core";
import Link from "next/link";
import { startTransition, useState, ViewTransition } from "react";
import { formatDay, formatTimestamp } from "@/lib/format";
import { Avatar } from "./avatar";
import { Icon, PriorityIcon, TypeIcon } from "./icons";

type Filter = "active" | "done" | "all";

const tone: Record<string, string> = { todo: "var(--todo)", in_progress: "var(--progress)", in_review: "var(--review)", done: "var(--done)" };
const toneOf = (key: string) => tone[key] ?? "var(--todo)";
const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** Epics as a card grid. Opening one stretches that card across the row so its issues fit. */
export function EpicList({ base, rows, people }: { base: string; rows: EpicSummary[]; people: Record<string, string> }) {
  const [filter, setFilter] = useState<Filter>("active");
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const epics = rows.filter((row) => row.id);
  const loose = rows.find((row) => !row.id);
  const counts: Record<Filter, number> = { active: epics.filter((row) => !row.done).length, done: epics.filter((row) => row.done).length, all: epics.length };
  const shown = [...epics.filter((row) => (filter === "all" ? true : filter === "done" ? row.done : !row.done)), ...(loose && filter !== "done" ? [loose] : [])];
  // Both run as transitions, so the grid morphs: cards glide to their new places instead of jumping.
  const toggle = (id: string) =>
    startTransition(() =>
      setOpen((last) => {
        const next = new Set(last);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      }),
    );
  const pick = (next: Filter) => startTransition(() => setFilter(next));

  return (
    <>
      <div className="tabs" role="tablist" aria-label="Which epics">
        {(["active", "done", "all"] as const).map((item) => (
          <button key={item} type="button" role="tab" aria-selected={filter === item} onClick={() => pick(item)}>
            {item === "active" ? "Active" : item === "done" ? "Done" : "All"}
            <span className="count">{counts[item]}</span>
          </button>
        ))}
      </div>
      {shown.length ? (
        <ul className="epic-list">
          {shown.map((row, index) => {
            const id = row.id ?? "none";
            const expanded = open.has(id);
            return (
              <ViewTransition key={id} name={`epic-${id.replace(/[^a-zA-Z0-9_-]/g, "")}`} update="epic-morph" enter="epic-enter" exit="epic-exit">
              <li className="epic-row" data-open={expanded || undefined} data-done={row.done || undefined} style={{ "--i": index } as React.CSSProperties}>
                <button type="button" className="epic-head" aria-expanded={expanded} aria-controls={`epic-${id}`} onClick={() => toggle(id)}>
                  <Icon name="chevron-right" size={14} className="epic-chevron" />
                  <span className="epic-id">
                    {row.id ? <TypeIcon type="epic" size={18} /> : <span className="epic-loose" aria-hidden="true" />}
                    {row.key ? <span className="mono muted">{row.key}</span> : null}
                  </span>
                  <span className="epic-flags">
                    {row.overdue ? (
                      <span className="epic-flag" data-kind="overdue" title={`${plural(row.overdue, "issue")} overdue`}>
                        <Icon name="clock" size={12} />
                        {row.overdue}
                      </span>
                    ) : null}
                    {row.blocked ? (
                      <span className="epic-flag" data-kind="blocked" title={`${plural(row.blocked, "issue")} blocked`}>
                        <Icon name="alert" size={12} />
                        {row.blocked}
                      </span>
                    ) : null}
                    {row.assigneeId ? <Avatar name={people[row.assigneeId] ?? null} size={20} /> : null}
                  </span>
                  <span className="epic-name">
                    <strong>{row.summary}</strong>
                  </span>
                  <span className="epic-meter" aria-hidden="true">
                    {row.byStatus
                      .filter((part) => part.count)
                      .map((part) => (
                        <span key={part.id} style={{ flexGrow: part.count, background: toneOf(part.key) }} />
                      ))}
                  </span>
                  <span className="epic-count">
                    <strong>{row.total ? `${row.percent}%` : "Empty"}</strong>
                    <span className="muted">{row.total ? `${row.doneCount} of ${plural(row.total, "issue")}` : "no issues yet"}</span>
                  </span>
                  <span className="sr-only">{`${row.percent}% done, ${row.overdue} overdue, ${row.blocked} blocked`}</span>
                </button>
                <div id={`epic-${id}`} className="epic-body" hidden={!expanded}>
                  {expanded ? <EpicDetails row={row} base={base} people={people} /> : null}
                </div>
              </li>
              </ViewTransition>
            );
          })}
        </ul>
      ) : (
        <p className="muted epic-none">{filter === "done" ? "No epic is done yet." : "Every epic is done."}</p>
      )}
    </>
  );
}

function EpicDetails({ row, base, people }: { row: EpicSummary; base: string; people: Record<string, string> }) {
  const span = [row.startOn ? `Starts ${formatDay(row.startOn)}` : null, row.dueOn ? `${row.startOn ? "due" : "Due"} ${formatDay(row.dueOn)}` : null].filter(Boolean).join(", ");
  return (
    <div className="epic-details">
      <div className="epic-stats">
        <table className="epic-table">
          <caption className="sr-only">Issues in {row.summary} by status</caption>
          <thead>
            <tr>
              <th scope="col">Status</th>
              <th scope="col">Issues</th>
              <th scope="col">Share</th>
            </tr>
          </thead>
          <tbody>
            {row.byStatus.map((part) => (
              <tr key={part.id}>
                <th scope="row">
                  <span className="epic-status">
                    <span className="dot" data-status={part.key} />
                    {part.name}
                  </span>
                </th>
                <td>{part.count}</td>
                <td>
                  <span className="epic-share" style={{ "--share": row.total ? part.count / row.total : 0, "--tone": toneOf(part.key) } as React.CSSProperties} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <dl className="epic-facts">
          <div>
            <dt>Points</dt>
            <dd>{row.points.total ? `${row.points.done} of ${row.points.total}` : "None set"}</dd>
          </div>
          <div data-alert={row.overdue || undefined}>
            <dt>Overdue</dt>
            <dd>{row.overdue}</dd>
          </div>
          <div data-alert={row.blocked || undefined}>
            <dt>Blocked</dt>
            <dd>{row.blocked}</dd>
          </div>
          <div>
            <dt>Unassigned</dt>
            <dd>{row.unassigned}</dd>
          </div>
        </dl>
        <p className="muted epic-dates">
          {span ? `${span}. ` : ""}
          {row.updatedAt ? `Last change ${formatTimestamp(row.updatedAt)}.` : ""}
        </p>
        {row.key ? (
          <Link href={`${base}/issues/${row.key}`} className="button button-sm button-ghost epic-open">
            Open the epic
            <Icon name="arrow-right" size={14} />
          </Link>
        ) : null}
      </div>
      <div className="epic-work">
        <h3>Open work</h3>
        {row.open.length ? (
          <ul className="epic-issues">
            {row.open.slice(0, 6).map((item) => (
              <li key={item.key}>
                <Link href={`${base}/issues/${item.key}`}>
                  <TypeIcon type={item.type} size={15} />
                  <span className="mono muted">{item.key}</span>
                  <span className="epic-issue-summary">{item.summary}</span>
                  {item.overdue ? <span className="epic-flag" data-kind="overdue">Overdue</span> : item.blocked ? <span className="epic-flag" data-kind="blocked">Blocked</span> : null}
                  <PriorityIcon priority={item.priority} size={14} />
                  <span className="dot" data-status={item.statusKey} title={item.statusName} />
                  <Avatar name={item.assigneeId ? people[item.assigneeId] ?? null : null} size={18} />
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">{row.total ? "Nothing left open." : "Nothing here yet."}</p>
        )}
        {row.open.length > 6 ? <p className="muted epic-more">and {plural(row.open.length - 6, "more issue")}</p> : null}
        <h3>Recent comments</h3>
        {row.comments.length ? (
          <ul className="epic-comments">
            {row.comments.map((comment) => (
              <li key={`${comment.issueKey}-${comment.createdAt}`}>
                <Avatar name={people[comment.authorId] ?? "Someone"} size={20} />
                <div>
                  <p className="epic-comment-meta">
                    <strong>{people[comment.authorId] ?? "Someone"}</strong> on{" "}
                    <Link href={`${base}/issues/${comment.issueKey}`} className="mono">
                      {comment.issueKey}
                    </Link>
                    , {formatTimestamp(comment.createdAt)}
                  </p>
                  <p className="epic-comment-body">{withCode(comment.body.length > 220 ? `${comment.body.slice(0, 220).trimEnd()}…` : comment.body)}</p>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">No comments yet.</p>
        )}
      </div>
    </div>
  );
}

/** A comment's `code` spans as code; the rest stays plain text. */
function withCode(text: string) {
  return text.split("`").map((part, index) => (index % 2 ? <code key={index}>{part}</code> : part));
}

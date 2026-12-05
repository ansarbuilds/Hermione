"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { moveToSprint } from "@/app/w/[workspace]/sprints/actions";
import type { Status } from "@hermione/domain";
import type { BoardCard } from "./board";

type BacklogCard = BoardCard & { archived?: boolean };

/** A saved backlog view is the issue list's query string. Apply the fields the panel can see. */
function matchesView(issue: BacklogCard, query: string): boolean {
  const params = new URLSearchParams(query);
  const text = (params.get("q") ?? "").trim().toLowerCase();
  if (text && !issue.summary.toLowerCase().includes(text) && !issue.key.toLowerCase().includes(text)) return false;
  const type = params.get("type");
  if (type && issue.type !== type) return false;
  const status = params.get("status");
  if (status && issue.statusId !== status) return false;
  const priority = params.get("priority");
  if (priority && issue.priority !== priority) return false;
  const assignee = params.get("assignee");
  if (assignee && (issue.assigneeId ?? "none") !== assignee) return false;
  const label = params.get("label");
  if (label && !issue.labels.includes(label)) return false;
  const archived = params.get("archived");
  if (archived === "1") return Boolean(issue.archived);
  if (archived === "0") return !issue.archived;
  return true;
}
import { Avatar } from "./avatar";
import { Icon, TypeIcon } from "./icons";

const OPEN_KEY = "hermione-board-backlog";

/**
 * The issues no sprint has picked up, under the board that can take them.
 * The board used to be the active sprint alone and the backlog had its own
 * tab; one screen now answers "what is this sprint doing, and what is next".
 */
export function BacklogPanel({
  slug,
  basePath,
  sprint,
  issues,
  statuses,
  canSave,
  views = [],
}: {
  slug: string;
  basePath: string;
  /** The running sprint that picked issues move into, if there is one. */
  sprint: { id: string; name: string } | null;
  issues: BacklogCard[];
  statuses: Status[];
  canSave: boolean;
  /** Saved views from the old Backlog page, so they still narrow this list. */
  views?: { id: string; name: string; query: string }[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(true);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [moving, startMoving] = useTransition();
  const [viewId, setViewId] = useState<string | null>(null);

  // Remember whether the panel was left open, like the board's column groups.
  useEffect(() => {
    try {
      if (localStorage.getItem(OPEN_KEY) === "0") setOpen(false);
    } catch {}
  }, []);

  function toggle(next: boolean) {
    setOpen(next);
    try {
      localStorage.setItem(OPEN_KEY, next ? "1" : "0");
    } catch {}
  }

  function pick(id: string) {
    setPicked((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function move() {
    if (!sprint || picked.size === 0) return;
    const ids = [...picked];
    setError(null);
    startMoving(async () => {
      const result = await moveToSprint(slug, ids, sprint.id);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setPicked(new Set());
      router.refresh();
    });
  }

  const status = (id: string) => statuses.find((item) => item.id === id);
  const view = views.find((item) => item.id === viewId);
  const shown = view ? issues.filter((issue) => matchesView(issue, view.query)) : issues;

  return (
    <section className="backlog-panel" aria-label="Backlog" id="backlog">
      <header className="backlog-head">
        <button
          type="button"
          className="backlog-toggle"
          aria-expanded={open}
          aria-controls="backlog-list"
          onClick={() => toggle(!open)}
        >
          <Icon name={open ? "chevron-down" : "chevron-right"} size={14} />
          <Icon name="backlog" size={14} />
          <span>Backlog</span>
          <span className="backlog-count">{issues.length}</span>
        </button>
        {open && canSave && sprint && picked.size > 0 ? (
          <div className="backlog-actions">
            <span className="muted">{picked.size} selected</span>
            <button
              type="button"
              className="button button-sm"
              onClick={move}
              disabled={moving}
            >
              {moving ? "Moving…" : `Move to ${sprint.name}`}
              <Icon name="arrow-right" size={14} />
            </button>
          </div>
        ) : null}
      </header>

      {views.length ? (
        <div className="backlog-views" role="group" aria-label="Saved views">
          <button type="button" className="chip" aria-pressed={viewId === null} onClick={() => setViewId(null)}>
            All
          </button>
          {views.map((item) => (
            <button
              key={item.id}
              type="button"
              className="chip"
              aria-pressed={viewId === item.id}
              onClick={() => setViewId(item.id)}
            >
              {item.name}
            </button>
          ))}
        </div>
      ) : null}

      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}

      {open ? (
        shown.length ? (
          <ul className="backlog-list" id="backlog-list">
            {shown.map((issue, index) => {
              const column = status(issue.statusId);
              return (
                <li key={issue.id} className="backlog-row" data-archived={issue.archived || undefined} style={{ "--i": Math.min(index, 12) } as React.CSSProperties}>
                  {canSave && sprint && !issue.archived ? (
                    <input
                      type="checkbox"
                      className="backlog-pick"
                      checked={picked.has(issue.id)}
                      onChange={() => pick(issue.id)}
                      aria-label={`Pick ${issue.key} for ${sprint.name}`}
                    />
                  ) : null}
                  <span className="type" data-type={issue.type}>
                    <TypeIcon type={issue.type} size={14} />
                  </span>
                  <Link
                    className="mono backlog-key"
                    href={`${basePath}/issues/${issue.key}`}
                  >
                    {issue.key}
                  </Link>
                  <Link
                    className="backlog-summary"
                    href={`${basePath}/board?peek=${issue.key}`}
                    scroll={false}
                  >
                    {issue.summary}
                  </Link>
                  <span className="status" data-status={column?.key}>
                    <span className="dot" data-status={column?.key} aria-hidden="true" />
                    {issue.archived ? "Archived" : column?.name ?? "Unknown"}
                  </span>
                  <span className="points" title="Story points">
                    {issue.storyPoints ?? "–"}
                  </span>
                  <Avatar name={issue.assigneeName} size={20} label="" />
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="backlog-empty muted">
            {view ? "Nothing in this view." : "Nothing is waiting. Issues you create without a sprint land here."}
          </p>
        )
      ) : null}

      {open && !sprint ? (
        <p className="backlog-empty muted">
          No sprint is running, so picked issues have nowhere to go yet.{" "}
          <Link href={`${basePath}/sprints`}>Plan a sprint</Link>.
        </p>
      ) : null}
    </section>
  );
}

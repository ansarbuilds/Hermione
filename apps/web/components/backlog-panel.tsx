"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { moveToSprint } from "@/app/w/[workspace]/sprints/actions";
import type { Status } from "@hermione/domain";
import type { BoardCard } from "./board";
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
}: {
  slug: string;
  basePath: string;
  /** The running sprint that picked issues move into, if there is one. */
  sprint: { id: string; name: string } | null;
  issues: BoardCard[];
  statuses: Status[];
  canSave: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(true);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [moving, startMoving] = useTransition();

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

      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}

      {open ? (
        issues.length ? (
          <ul className="backlog-list" id="backlog-list">
            {issues.map((issue) => {
              const column = status(issue.statusId);
              return (
                <li key={issue.id} className="backlog-row">
                  {canSave && sprint ? (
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
                    {column?.name ?? "Unknown"}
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
            Nothing is waiting. Issues you create without a sprint land here.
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

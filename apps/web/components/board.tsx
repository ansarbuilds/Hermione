"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { moveIssue } from "@/app/w/[workspace]/board/actions";
import type { IssueType, Priority, Status } from "@hermione/domain";
import { initials, priorityLabel, typeLabel } from "@/lib/format";

export interface BoardCard {
  id: string;
  key: string;
  summary: string;
  type: IssueType;
  priority: Priority;
  storyPoints: number | null;
  statusId: string;
  assigneeName: string | null;
  labels: string[];
}

export interface BoardColumnModel {
  status: Status;
  issues: BoardCard[];
}

export function Board({
  columns,
  basePath,
  workspaceSlug,
  canSave,
}: {
  columns: BoardColumnModel[];
  basePath: string;
  workspaceSlug: string;
  canSave: boolean;
}) {
  const [state, setState] = useState(columns);
  const [over, setOver] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [settledId, setSettledId] = useState<string | null>(null);
  const [landedColumn, setLandedColumn] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const settleTimer = useRef<number | null>(null);
  const [, startTransition] = useTransition();

  useEffect(
    () => () => {
      if (settleTimer.current) window.clearTimeout(settleTimer.current);
    },
    [],
  );

  // The server sends fresh columns after every saved move. Re-sync on that
  // change rather than remounting the board, which would cut the settle
  // animation short. remoteSignature only changes when the board does.
  const remoteSignature = columns
    .map(
      (column) =>
        `${column.status.id}:${column.issues.map((issue) => `${issue.id}=${issue.statusId}`).join(",")}`,
    )
    .join("|");

  useEffect(() => {
    setState(columns);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remoteSignature]);

  function move(issueId: string, statusId: string) {
    const before = state;
    const current = before.flatMap((column) => column.issues).find((issue) => issue.id === issueId);
    if (!current || current.statusId === statusId) return;
    const destination = before.find((column) => column.status.id === statusId);
    place(issueId, statusId);
    setSettledId(issueId);
    setLandedColumn(statusId);
    setAnnouncement(`${current.key} moved to ${destination?.status.name ?? "another column"}.`);
    if (settleTimer.current) window.clearTimeout(settleTimer.current);
    settleTimer.current = window.setTimeout(() => {
      setSettledId((current) => (current === issueId ? null : current));
      setLandedColumn((current) => (current === statusId ? null : current));
    }, 520);
    if (!canSave) return;
    setError(null);
    startTransition(async () => {
      try {
        await moveIssue(workspaceSlug, issueId, statusId);
      } catch {
        setState(before);
        setAnnouncement("");
        setError(`Couldn't save the move for ${current.key}. It has been put back.`);
      }
    });
  }

  function place(issueId: string, statusId: string) {
    setState((current) => {
      let moved: BoardCard | undefined;
      const stripped = current.map((column) => ({
        ...column,
        issues: column.issues.filter((issue) => {
          if (issue.id !== issueId) return true;
          moved = issue;
          return false;
        }),
      }));
      if (!moved || moved.statusId === statusId) return current;
      const next = { ...moved, statusId };
      return stripped.map((column) =>
        column.status.id === statusId ? { ...column, issues: [...column.issues, next] } : column,
      );
    });
  }

  return (
    <div className="board-scroll">
      <p className="sr-only" role="status">
        {announcement}
      </p>
      {error ? (
        <p className="board-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="board" data-dragging={draggingId ? "true" : "false"}>
        {state.map((column) => (
          <section
            key={column.status.id}
            className="column"
            data-over={over === column.status.id}
            data-landed={landedColumn === column.status.id ? "true" : undefined}
            aria-label={column.status.name}
            onDragOver={(event) => {
              event.preventDefault();
              setOver(column.status.id);
            }}
            onDragLeave={() => setOver((current) => (current === column.status.id ? null : current))}
            onDrop={(event) => {
              event.preventDefault();
              const issueId = event.dataTransfer.getData("text/plain");
              setOver(null);
              if (issueId) move(issueId, column.status.id);
            }}
          >
            <header className="column-head">
              <h2>
                <span className="dot" data-status={column.status.key} aria-hidden="true" />
                {column.status.name}
              </h2>
              <span className="count">{column.issues.length}</span>
            </header>
            {column.issues.length === 0 ? (
              <p className="empty">
                <span className="empty-idle">Nothing here</span>
                <span className="empty-drop">Drop to move here</span>
              </p>
            ) : null}
            {column.issues.map((issue) => (
              <article
                key={issue.id}
                className={draggingId === issue.id ? "card is-dragging" : "card"}
                data-settled={settledId === issue.id ? "true" : undefined}
                draggable
                onDragStart={(event) => {
                  if ((event.target as HTMLElement).closest("select")) {
                    event.preventDefault();
                    return;
                  }
                  event.dataTransfer.setData("text/plain", issue.id);
                  event.dataTransfer.effectAllowed = "move";
                  setDraggingId(issue.id);
                }}
                onDragEnd={() => {
                  setDraggingId(null);
                  setOver(null);
                }}
              >
                <div className="card-top">
                  <span className="type" data-type={issue.type}>
                    {typeLabel[issue.type]}
                  </span>
                  <span className="mono">{issue.key}</span>
                </div>
                <Link className="card-title" draggable={false} href={`${basePath}/issues/${issue.key}`}>
                  {issue.summary}
                </Link>
                {issue.labels.length > 0 ? (
                  <ul className="labels">
                    {issue.labels.map((label) => (
                      <li key={label}>{label}</li>
                    ))}
                  </ul>
                ) : null}
                <footer className="card-foot">
                  <span className="priority" data-priority={issue.priority}>
                    {priorityLabel[issue.priority]}
                  </span>
                  <span className="points">{issue.storyPoints ?? "–"}</span>
                  {issue.assigneeName ? (
                    <span className="avatar" title={`Assigned to ${issue.assigneeName}`}>
                      <span aria-hidden="true">{initials(issue.assigneeName)}</span>
                      <span className="sr-only">Assigned to {issue.assigneeName}</span>
                    </span>
                  ) : (
                    <span className="avatar avatar-empty" title="Unassigned">
                      <span aria-hidden="true">–</span>
                      <span className="sr-only">Unassigned</span>
                    </span>
                  )}
                  <span className="move">
                    <select
                      aria-label={`Move ${issue.key} to another status`}
                      title={`Move ${issue.key}`}
                      value={issue.statusId}
                      onChange={(event) => move(issue.id, event.target.value)}
                    >
                      {state.map((option) => (
                        <option key={option.status.id} value={option.status.id}>
                          {option.status.name}
                        </option>
                      ))}
                    </select>
                  </span>
                </footer>
              </article>
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}

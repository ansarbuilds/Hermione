"use client";

import Link from "next/link";
import { useState } from "react";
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

export function Board({ columns, basePath }: { columns: BoardColumnModel[]; basePath: string }) {
  const [state, setState] = useState(columns);
  const [over, setOver] = useState<string | null>(null);

  function move(issueId: string, statusId: string) {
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
      <div className="board">
        {state.map((column) => (
          <section
            key={column.status.id}
            className="column"
            data-over={over === column.status.id}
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
              <h2>{column.status.name}</h2>
              <span className="count">{column.issues.length}</span>
            </header>
            {column.issues.length === 0 ? <p className="empty">Nothing here</p> : null}
            {column.issues.map((issue) => (
              <article key={issue.id} className="card" draggable onDragStart={(event) => {
                event.dataTransfer.setData("text/plain", issue.id);
                event.dataTransfer.effectAllowed = "move";
              }}>
                <div className="card-top">
                  <span className="type" data-type={issue.type}>
                    {typeLabel[issue.type]}
                  </span>
                  <span className="mono">{issue.key}</span>
                </div>
                <Link href={`${basePath}/issues/${issue.key}`}>{issue.summary}</Link>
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
                    <span className="avatar" title={issue.assigneeName}>
                      {initials(issue.assigneeName)}
                    </span>
                  ) : (
                    <span className="avatar avatar-empty" title="Unassigned">
                      –
                    </span>
                  )}
                  <label className="move">
                    <span className="sr-only">Move {issue.key}</span>
                    <select
                      aria-label={`Move ${issue.key}`}
                      value={issue.statusId}
                      onChange={(event) => move(issue.id, event.target.value)}
                    >
                      {state.map((option) => (
                        <option key={option.status.id} value={option.status.id}>
                          {option.status.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </footer>
              </article>
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}

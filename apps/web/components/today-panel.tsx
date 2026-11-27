"use client";

import { useState } from "react";
import type { IssueType, Priority } from "@hermione/domain";
import { quickCreateIssue } from "@/app/w/[workspace]/board/actions";
import { PriorityIcon, TypeIcon } from "./icons";

export type TodayItem = { key: string; summary: string; type: IssueType; priority: Priority; note: string; tone: "late" | "today" | "doing" | "" };

/**
 * The menu bar window (C3): your work for today and a quick-add box. Issues
 * open in the main window (the desktop app catches /today/open/…).
 */
export function TodayPanel({ slug, project, items, onAdded }: { slug: string; project: string; items: TodayItem[]; onAdded: () => void }) {
  const [text, setText] = useState("");
  const [note, setNote] = useState<string | null>(null);

  async function add() {
    const value = text.trim();
    if (!value) return;
    const result = await quickCreateIssue(slug, null, value, true);
    if (result.ok) {
      setText("");
      setNote(`${result.value} added.`);
      onAdded();
    } else setNote(result.error);
  }

  return (
    <div className="today">
      <form
        className="today-add"
        onSubmit={(event) => {
          event.preventDefault();
          void add();
        }}
      >
        <input autoFocus value={text} placeholder="Add an issue… p1 @name #label friday" aria-label={`New issue in ${project}`} onChange={(event) => setText(event.target.value)} />
      </form>
      {note ? (
        <p className="today-note muted" role="status">
          {note}
        </p>
      ) : null}
      <h1>Today in {project}</h1>
      {items.length === 0 ? (
        <p className="muted">Nothing due, late or in progress for you.</p>
      ) : (
        <ul className="today-list">
          {items.map((item) => (
            <li key={item.key}>
              <a href={`/today/open/issues/${item.key}`}>
                <TypeIcon type={item.type} />
                <PriorityIcon priority={item.priority} />
                <span className="today-summary">{item.summary}</span>
                {item.note ? (
                  <span className="today-tag" data-tone={item.tone}>
                    {item.note}
                  </span>
                ) : null}
              </a>
            </li>
          ))}
        </ul>
      )}
      <a className="today-more" href="/today/open/issues">
        All issues
      </a>
    </div>
  );
}

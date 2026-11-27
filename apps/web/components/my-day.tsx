"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { IssueType, Priority } from "@hermione/domain";
import { moveIssue } from "@/app/w/[workspace]/board/actions";
import { Icon, PriorityIcon, TypeIcon } from "./icons";
import { useAction } from "./use-action";

export type MyDayIssue = { id: string; key: string; summary: string; type: IssueType; priority: Priority; status: string; done: boolean; why: "late" | "today" | "doing" | "" };

const whyLabel = { late: "Late", today: "Due today", doing: "In progress", "": "" } as const;

/**
 * My day (C14): pick what you'll do today, then work down a short list. The
 * picks are yours and this device's, and start fresh each day.
 */
export function MyDay({ slug, today, issues, suggested, doneStatusId }: { slug: string; today: string; issues: MyDayIssue[]; suggested: string[]; doneStatusId: string | null }) {
  const storage = `hermione.myday.${slug}`;
  const [picked, setPicked] = useState<string[] | null>(null);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const { run } = useAction();

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storage) ?? "null") as { day: string; keys: string[] } | null;
      setPicked(saved && saved.day === today ? saved.keys : []);
    } catch {
      setPicked([]);
    }
  }, [storage, today]);

  const save = (keys: string[]) => {
    setPicked(keys);
    try {
      localStorage.setItem(storage, JSON.stringify({ day: today, keys }));
    } catch {
      // Private windows may refuse storage; the list still works until reload.
    }
  };

  const byKey = useMemo(() => new Map(issues.map((issue) => [issue.key, ticked.has(issue.key) ? { ...issue, done: true } : issue])), [issues, ticked]);
  const list = (picked ?? []).map((key) => byKey.get(key)).filter((issue): issue is MyDayIssue => Boolean(issue));
  const rest = issues.filter((issue) => !issue.done && !(picked ?? []).includes(issue.key));
  const suggestions = rest.filter((issue) => suggested.includes(issue.key));
  const others = rest.filter((issue) => !suggested.includes(issue.key));
  const finished = list.filter((issue) => issue.done).length;

  const move = (key: string, by: number) => {
    const keys = [...(picked ?? [])];
    const at = keys.indexOf(key);
    const to = at + by;
    if (at < 0 || to < 0 || to >= keys.length) return;
    [keys[at], keys[to]] = [keys[to]!, keys[at]!];
    save(keys);
  };

  const row = (issue: MyDayIssue, inDay: boolean) => (
    <li key={issue.key} className="myday-row" data-done={issue.done || undefined}>
      {inDay && doneStatusId ? (
        <input
          type="checkbox"
          checked={issue.done}
          disabled={issue.done}
          aria-label={`Mark ${issue.key} done`}
          onChange={async () => {
            setTicked((current) => new Set(current).add(issue.key));
            const ok = await run(() => moveIssue(slug, issue.id, doneStatusId), `${issue.key} done.`);
            if (!ok)
              setTicked((current) => {
                const next = new Set(current);
                next.delete(issue.key);
                return next;
              });
          }}
        />
      ) : null}
      <TypeIcon type={issue.type} size={14} />
      <PriorityIcon priority={issue.priority} />
      <Link href={`/w/${slug}/issues/${issue.key}`} className="mono">
        {issue.key}
      </Link>
      <span className="myday-summary">{issue.summary}</span>
      {issue.why ? <span className="myday-why" data-why={issue.why}>{whyLabel[issue.why]}</span> : <span className="muted">{issue.status}</span>}
      {inDay ? (
        <span className="myday-tools">
          <button type="button" className="icon-button small" aria-label={`Move ${issue.key} up`} onClick={() => move(issue.key, -1)}>
            <Icon name="chevron-down" size={14} style={{ transform: "rotate(180deg)" }} />
          </button>
          <button type="button" className="icon-button small" aria-label={`Move ${issue.key} down`} onClick={() => move(issue.key, 1)}>
            <Icon name="chevron-down" size={14} />
          </button>
          <button type="button" className="icon-button small" aria-label={`Take ${issue.key} off My day`} onClick={() => save((picked ?? []).filter((key) => key !== issue.key))}>
            <Icon name="plus" size={14} style={{ transform: "rotate(45deg)" }} />
          </button>
        </span>
      ) : (
        <button type="button" className="button button-sm button-ghost" aria-label={`Add ${issue.key} to My day`} onClick={() => save([...(picked ?? []), issue.key])}>
          <Icon name="plus" size={13} /> Add
        </button>
      )}
    </li>
  );

  if (picked === null) return <div className="myday" aria-busy="true" />;

  return (
    <div className="myday">
      <section className="panel myday-today" aria-labelledby="myday-today">
        <div className="panel-head">
          <h2 id="myday-today" className="section-title">
            <Icon name="sun" size={16} />
            Today
          </h2>
          <span className="muted" aria-live="polite">{list.length ? `${finished} of ${list.length} done` : ""}</span>
        </div>
        {list.length ? (
          <ul className="myday-list">{list.map((issue) => row(issue, true))}</ul>
        ) : (
          <p className="muted">Nothing picked yet. Add a few issues from below: three to five is a good day.</p>
        )}
        {list.length && finished === list.length ? <p className="myday-cheer">All done for today. 🎉</p> : null}
      </section>
      {suggestions.length ? (
        <section className="panel" aria-labelledby="myday-suggested">
          <h2 id="myday-suggested" className="section-title">
            <Icon name="sparkles" size={16} />
            Suggested
          </h2>
          <ul className="myday-list">{suggestions.map((issue) => row(issue, false))}</ul>
          {suggestions.length > 1 ? (
            <button type="button" className="text-button" onClick={() => save([...(picked ?? []), ...suggestions.map((issue) => issue.key)])}>
              Add all {suggestions.length}
            </button>
          ) : null}
        </section>
      ) : null}
      {others.length ? (
        <section className="panel" aria-labelledby="myday-rest">
          <h2 id="myday-rest" className="section-title">
            <Icon name="issues" size={16} />
            Your other open issues
          </h2>
          <ul className="myday-list">{others.slice(0, 30).map((issue) => row(issue, false))}</ul>
        </section>
      ) : null}
    </div>
  );
}

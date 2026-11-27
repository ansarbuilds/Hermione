"use client";

import Link from "next/link";
import { useState } from "react";
import type { IssueType, Priority } from "@hermione/domain";
import { Icon, TypeIcon } from "./icons";

type Item = { key: string; summary: string; type: IssueType; priority: Priority; dueOn: string; done: boolean; assignee: string | null };

const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const pad = (n: number) => String(n).padStart(2, "0");

/** A month grid, weeks starting Monday. */
export function CalendarGrid({ slug, today, items, releases, sprints }: { slug: string; today: string; items: Item[]; releases: { name: string; on: string }[]; sprints: { name: string; ends: string }[] }) {
  const [month, setMonth] = useState(today.slice(0, 7));
  const [year, m] = month.split("-").map(Number) as [number, number];
  const first = new Date(Date.UTC(year, m - 1, 1));
  const offset = (first.getUTCDay() + 6) % 7;
  const daysIn = new Date(Date.UTC(year, m, 0)).getUTCDate();
  const cells = Math.ceil((offset + daysIn) / 7) * 7;
  const dayAt = (cell: number) => new Date(Date.UTC(year, m - 1, cell - offset + 1)).toISOString().slice(0, 10);
  const shift = (by: number) => {
    const next = new Date(Date.UTC(year, m - 1 + by, 1));
    setMonth(`${next.getUTCFullYear()}-${pad(next.getUTCMonth() + 1)}`);
  };
  const byDay = new Map<string, Item[]>();
  for (const item of items) byDay.set(item.dueOn, [...(byDay.get(item.dueOn) ?? []), item]);
  const inMonth = items.filter((item) => item.dueOn.startsWith(month)).length;
  const title = first.toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" });

  return (
    <div className="calendar">
      <div className="calendar-bar">
        <button type="button" className="icon-button" aria-label="Previous month" onClick={() => shift(-1)}>
          <Icon name="chevron-down" size={16} style={{ transform: "rotate(90deg)" }} />
        </button>
        <h2 aria-live="polite">{title}</h2>
        <button type="button" className="icon-button" aria-label="Next month" onClick={() => shift(1)}>
          <Icon name="chevron-down" size={16} style={{ transform: "rotate(-90deg)" }} />
        </button>
        <button type="button" className="chip" onClick={() => setMonth(today.slice(0, 7))}>
          Today
        </button>
        <span className="muted">{inMonth} due this month</span>
      </div>
      <div className="calendar-grid" role="group" aria-label={title}>
        {weekdays.map((name) => (
          <div key={name} className="calendar-head" aria-hidden="true">
            {name}
          </div>
        ))}
        {Array.from({ length: cells }, (_, cell) => {
          const day = dayAt(cell);
          const list = byDay.get(day) ?? [];
          const outside = !day.startsWith(month);
          return (
            <div key={day} className="calendar-day" role="group" data-outside={outside || undefined} data-today={day === today || undefined} aria-label={`${day}: ${list.length} due`}>
              <span className="calendar-date">{Number(day.slice(8))}</span>
              {releases.filter((release) => release.on === day).map((release) => (
                <span key={release.name} className="calendar-marker">
                  <Icon name="flag" size={11} /> {release.name}
                </span>
              ))}
              {sprints.filter((sprint) => sprint.ends === day).map((sprint) => (
                <span key={sprint.name} className="calendar-marker">
                  <Icon name="target" size={11} /> {sprint.name} ends
                </span>
              ))}
              {list.slice(0, 4).map((item) => (
                <Link key={item.key} href={`/w/${slug}/issues/${item.key}`} className="calendar-item" data-done={item.done || undefined} data-late={(!item.done && day < today) || undefined} title={`${item.key} ${item.summary}${item.assignee ? ` · ${item.assignee}` : ""}`}>
                  <TypeIcon type={item.type} />
                  <span>{item.summary}</span>
                </Link>
              ))}
              {list.length > 4 ? <span className="calendar-more">+{list.length - 4} more</span> : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

"use client";

import { ExampleButton } from "./example-button";
import { EmptyArt } from "./illustrations";
import Link from "next/link";
import { useRef, useState } from "react";
import { setDates } from "@/app/w/[workspace]/sprints/actions";
import { formatDay } from "@/lib/format";
import { dependencyWarnings } from "@hermione/core";
import { Icon, TypeIcon } from "./icons";
import { useAction } from "./use-action";

export type RoadmapItem = {
  id: string;
  key: string;
  summary: string;
  startOn: string;
  endOn: string;
  /** True when the dates were guessed rather than set. */
  guessed: boolean;
  done: number;
  total: number;
  statusKey: string;
  /** Epics this one waits on (C12). */
  waitsOn?: string[];
};

const DAY = 86400000;
const PX = 18;
const toT = (d: string) => Date.parse(`${d}T00:00:00Z`);
const toD = (t: number) => new Date(t).toISOString().slice(0, 10);

export function Roadmap({ slug, items, editable }: { slug: string; items: RoadmapItem[]; editable: boolean }) {
  const { run } = useAction();
  const [drag, setDrag] = useState<{ id: string; mode: "move" | "end" | "start"; x: number; start: string; end: string } | null>(null);
  const [preview, setPreview] = useState<Record<string, { startOn: string; endOn: string }>>({});
  const scroller = useRef<HTMLDivElement>(null);

  const today = toD(Date.now());
  const all = items.flatMap((item) => [toT(item.startOn), toT(item.endOn)]).concat(toT(today));
  const from = Math.min(...all) - 14 * DAY;
  const to = Math.max(Math.max(...all) + 28 * DAY, from + 120 * DAY);
  const days = Math.round((to - from) / DAY);
  const x = (d: string) => Math.round((toT(d) - from) / DAY) * PX;

  const months: { label: string; left: number }[] = [];
  for (let t = from; t <= to; t += DAY) {
    const date = new Date(t);
    if (date.getUTCDate() === 1 || t === from) {
      months.push({ label: date.toLocaleString("en", { month: "short", year: "numeric", timeZone: "UTC" }), left: ((t - from) / DAY) * PX });
    }
  }

  function onMove(event: React.PointerEvent) {
    if (!drag) return;
    const shift = Math.round((event.clientX - drag.x) / PX) * DAY;
    let start = toT(drag.start);
    let end = toT(drag.end);
    if (drag.mode === "move") {
      start += shift;
      end += shift;
    } else if (drag.mode === "end") {
      end = Math.max(start, end + shift);
    } else {
      start = Math.min(end, start + shift);
    }
    setPreview((current) => ({ ...current, [drag.id]: { startOn: toD(start), endOn: toD(end) } }));
  }

  async function onUp() {
    if (!drag) return;
    const next = preview[drag.id];
    setDrag(null);
    if (next && (next.startOn !== drag.start || next.endOn !== drag.end)) {
      await run(() => setDates(slug, drag.id, next.startOn, next.endOn), `Dates set: ${formatDay(next.startOn)} – ${formatDay(next.endOn)}.`);
    }
    setPreview((current) => {
      const copy = { ...current };
      delete copy[drag.id];
      return copy;
    });
  }

  const ROW = 52;
  const HEAD = 40;
  const dated = items.map((item) => ({ ...item, ...(preview[item.id] ?? {}) }));
  const warnings = dependencyWarnings(dated, new Map(items.map((item) => [item.id, new Set(item.waitsOn ?? [])])));
  const row = new Map(items.map((item, index) => [item.id, index]));
  const arrows = dated.flatMap((item) =>
    (item.waitsOn ?? []).flatMap((id) => {
      const blocker = dated.find((other) => other.id === id);
      if (!blocker) return [];
      const x1 = x(blocker.endOn) + PX;
      const y1 = HEAD + row.get(id)! * ROW + ROW / 2;
      const x2 = x(item.startOn);
      const y2 = HEAD + row.get(item.id)! * ROW + ROW / 2;
      const bend = Math.max(14, Math.abs(x2 - x1) / 2);
      return [{ key: `${id}-${item.id}`, d: `M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}`, late: warnings.get(item.id)?.includes(blocker.key) ?? false }];
    }),
  );

  if (items.length === 0) {
    return (
      <div className="empty-state">
        <EmptyArt kind="roadmap" />
        <strong>No epics yet.</strong>
        <p>Epics show up here as bars you can drag to plan when they start and finish.</p>
        {editable ? (
          <div className="empty-actions">
            <ExampleButton slug={slug} kind="epic" />
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="roadmap" onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
      <div className="roadmap-names">
        <div className="roadmap-corner">Epic</div>
        {items.map((item) => (
          <div key={item.id} className="roadmap-name">
            <TypeIcon type="epic" size={14} />
            <Link href={`/w/${slug}/issues/${item.key}`} className="mono">{item.key}</Link>
            <span>{item.summary}</span>
            {warnings.get(item.id) ? (
              <span className="roadmap-warning" role="note" title={`Starts before ${warnings.get(item.id)!.join(", ")} is due to finish`}>
                <Icon name="zap" size={13} />
                <span className="sr-only">Starts before {warnings.get(item.id)!.join(", ")} is due to finish</span>
              </span>
            ) : null}
          </div>
        ))}
      </div>
      <div className="roadmap-scroll" ref={scroller} tabIndex={0} role="region" aria-label="Roadmap timeline">
        <div className="roadmap-canvas" style={{ width: days * PX }}>
          <div className="roadmap-months">
            {months.map((month) => (
              <span key={month.left} style={{ left: month.left }}>{month.label}</span>
            ))}
          </div>
          {arrows.length ? (
            <svg className="roadmap-arrows" width={days * PX} height={HEAD + items.length * ROW} aria-hidden="true">
              <defs>
                <marker id="roadmap-head" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                  <path d="M0 0 L8 4 L0 8 z" fill="context-stroke" />
                </marker>
              </defs>
              {arrows.map((arrow) => (
                <path key={arrow.key} d={arrow.d} data-late={arrow.late || undefined} markerEnd="url(#roadmap-head)" />
              ))}
            </svg>
          ) : null}
          <div className="roadmap-today" style={{ left: x(today) }} aria-hidden="true">
            <span>Today</span>
          </div>
          {items.map((item) => {
            const dates = preview[item.id] ?? { startOn: item.startOn, endOn: item.endOn };
            const left = x(dates.startOn);
            const width = Math.max(PX, x(dates.endOn) - left + PX);
            const percent = item.total ? Math.round((item.done / item.total) * 100) : 0;
            const start = (mode: "move" | "end" | "start") => (event: React.PointerEvent) => {
              if (!editable) return;
              event.preventDefault();
              event.stopPropagation();
              (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
              setDrag({ id: item.id, mode, x: event.clientX, start: item.startOn, end: item.endOn });
            };
            return (
              <div key={item.id} className="roadmap-row">
                <div
                  className="roadmap-bar"
                  data-guessed={item.guessed}
                  data-dragging={drag?.id === item.id}
                  style={{ left, width }}
                  onPointerDown={start("move")}
                  role="img"
                  aria-label={`${item.key}: ${formatDay(dates.startOn)} to ${formatDay(dates.endOn)}, ${item.done} of ${item.total} child issues done${item.waitsOn?.length ? `, waits on ${item.waitsOn.map((id) => items.find((other) => other.id === id)?.key).filter(Boolean).join(", ")}` : ""}`}
                  title={`${formatDay(dates.startOn)} – ${formatDay(dates.endOn)}${item.guessed ? " (drag to set dates)" : ""}`}
                >
                  {editable ? <span className="roadmap-handle start" onPointerDown={start("start")} /> : null}
                  <span className="roadmap-fill" style={{ width: `${percent}%` }} />
                  <span className="roadmap-label">
                    {item.summary}
                    <em>{item.total ? `${item.done}/${item.total}` : ""}</em>
                  </span>
                  {editable ? <span className="roadmap-handle end" onPointerDown={start("end")} /> : null}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

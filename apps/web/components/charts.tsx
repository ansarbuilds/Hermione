"use client";

import { useState } from "react";
import { formatDay } from "@/lib/format";

const W = 900;
const H = 280;
const pad = { top: 16, right: 16, bottom: 30, left: 36 };

function ticks(max: number): number[] {
  if (max <= 0) return [0, 1];
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500].find((candidate) => candidate * 4 >= max) ?? Math.ceil(max / 4);
  const out: number[] = [];
  for (let v = 0; v < max + step; v += step) out.push(v);
  return out;
}

function TableView({ caption, head, rows }: { caption: string; head: string[]; rows: (string | number)[][] }) {
  return (
    <details className="chart-table">
      <summary>Show as a table</summary>
      <div className="md-table">
        <table>
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr>
              {head.map((cell) => (
                <th key={cell}>{cell}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={i}>
                {row.map((cell, j) => (
                  <td key={j}>{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

export function BurndownChart({ points }: { points: { date: string; ideal: number; remaining: number | null }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  if (points.length < 2) return <p className="muted">The sprint needs at least two days to chart.</p>;
  const max = Math.max(1, ...points.map((p) => Math.max(p.ideal, p.remaining ?? 0)));
  const yTicks = ticks(max);
  const top = yTicks[yTicks.length - 1]!;
  const x = (i: number) => pad.left + (i * (W - pad.left - pad.right)) / (points.length - 1);
  const y = (v: number) => pad.top + (1 - v / top) * (H - pad.top - pad.bottom);
  const actual = points.map((p, i) => (p.remaining === null ? null : [x(i), y(p.remaining)] as const)).filter((p): p is readonly [number, number] => Boolean(p));
  // Remaining work drops on the day it happens, so draw it as steps.
  const stepPath = actual.map(([px, py], i) => (i === 0 ? `M${px},${py}` : `H${px}V${py}`)).join("");
  const area = actual.length ? `${stepPath}V${y(0)}H${actual[0]![0]}Z` : "";
  const labelEvery = Math.ceil(points.length / 7);
  const hovered = hover !== null ? points[hover] : null;

  return (
    <figure className="chart">
      <div className="chart-legend">
        <span><i className="swatch-line" data-series="1" />Remaining points</span>
        <span><i className="swatch-line" data-series="ideal" />Ideal pace</span>
      </div>
      <div className="chart-frame">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Burndown: remaining story points by day against the ideal pace">
          <defs>
            <linearGradient id="burn-fill" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="var(--chart-1)" stopOpacity="0.22" />
              <stop offset="100%" stopColor="var(--chart-1)" stopOpacity="0" />
            </linearGradient>
          </defs>
          {yTicks.map((v) => (
            <g key={v}>
              <line x1={pad.left} x2={W - pad.right} y1={y(v)} y2={y(v)} className="chart-grid" />
              <text x={pad.left - 8} y={y(v)} className="chart-axis" textAnchor="end" dominantBaseline="middle">
                {v}
              </text>
            </g>
          ))}
          {points.map((p, i) =>
            i % labelEvery === 0 || i === points.length - 1 ? (
              <text key={p.date} x={x(i)} y={H - 8} className="chart-axis" textAnchor="middle">
                {formatDay(p.date)}
              </text>
            ) : null,
          )}
          <line x1={x(0)} y1={y(points[0]!.ideal)} x2={x(points.length - 1)} y2={y(points[points.length - 1]!.ideal)} className="chart-ideal" />
          {area ? <path d={area} fill="url(#burn-fill)" /> : null}
          {stepPath ? <path d={stepPath} className="chart-line" data-series="1" /> : null}
          {actual.length ? <circle cx={actual[actual.length - 1]![0]} cy={actual[actual.length - 1]![1]} r={5} className="chart-dot" data-series="1" /> : null}
          {hover !== null ? <line x1={x(hover)} x2={x(hover)} y1={pad.top} y2={y(0)} className="chart-crosshair" /> : null}
          {points.map((p, i) => (
            <rect
              key={p.date}
              x={x(i) - (W - pad.left - pad.right) / (points.length - 1) / 2}
              y={pad.top}
              width={(W - pad.left - pad.right) / (points.length - 1)}
              height={H - pad.top - pad.bottom}
              fill="transparent"
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
            />
          ))}
        </svg>
        {hovered ? (
          <div className="chart-tip" style={{ left: `${(x(hover!) / W) * 100}%` }}>
            <strong>{formatDay(hovered.date)}</strong>
            <span><i className="swatch-line" data-series="1" />{hovered.remaining === null ? "Not yet" : `${hovered.remaining} pts left`}</span>
            <span><i className="swatch-line" data-series="ideal" />{hovered.ideal} pts ideal</span>
          </div>
        ) : null}
      </div>
      <TableView
        caption="Burndown by day"
        head={["Day", "Remaining", "Ideal"]}
        rows={points.map((p) => [formatDay(p.date), p.remaining ?? "–", p.ideal])}
      />
    </figure>
  );
}

export function VelocityChart({ sprints }: { sprints: { name: string; committed: number; completed: number }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  if (sprints.length === 0) {
    return <p className="muted">Velocity appears after you complete your first sprint.</p>;
  }
  const max = Math.max(1, ...sprints.flatMap((s) => [s.committed, s.completed]));
  const yTicks = ticks(max);
  const top = yTicks[yTicks.length - 1]!;
  const inner = W - pad.left - pad.right;
  const group = inner / sprints.length;
  const bar = Math.min(28, (group - 24) / 2);
  const y = (v: number) => pad.top + (1 - v / top) * (H - pad.top - pad.bottom);
  const base = y(0);
  const r = Math.min(4, bar / 2);
  // A bar with a rounded top and a square foot on the baseline.
  const shape = (bx: number, v: number) => {
    const ty = y(v);
    if (base - ty < r) return `M${bx},${base}V${ty}H${bx + bar}V${base}Z`;
    return `M${bx},${base}V${ty + r}Q${bx},${ty} ${bx + r},${ty}H${bx + bar - r}Q${bx + bar},${ty} ${bx + bar},${ty + r}V${base}Z`;
  };
  const hovered = hover !== null ? sprints[hover] : null;
  return (
    <figure className="chart">
      <div className="chart-legend">
        <span><i className="swatch-box" data-series="1" />Committed</span>
        <span><i className="swatch-box" data-series="2" />Completed</span>
      </div>
      <div className="chart-frame">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Velocity: points committed and completed per sprint">
          {yTicks.map((v) => (
            <g key={v}>
              <line x1={pad.left} x2={W - pad.right} y1={y(v)} y2={y(v)} className="chart-grid" />
              <text x={pad.left - 8} y={y(v)} className="chart-axis" textAnchor="end" dominantBaseline="middle">
                {v}
              </text>
            </g>
          ))}
          {sprints.map((s, i) => {
            const cx = pad.left + group * i + group / 2;
            return (
              <g key={`${s.name}-${i}`} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
                <rect x={pad.left + group * i} y={pad.top} width={group} height={base - pad.top} fill={hover === i ? "var(--hover)" : "transparent"} />
                <path d={shape(cx - bar - 1, s.committed)} className="chart-bar" data-series="1" />
                <path d={shape(cx + 1, s.completed)} className="chart-bar" data-series="2" />
                <text x={cx} y={H - 8} className="chart-axis" textAnchor="middle">
                  {s.name.length > 14 ? `${s.name.slice(0, 13)}…` : s.name}
                </text>
              </g>
            );
          })}
        </svg>
        {hovered ? (
          <div className="chart-tip" style={{ left: `${((pad.left + group * hover! + group / 2) / W) * 100}%` }}>
            <strong>{hovered.name}</strong>
            <span><i className="swatch-box" data-series="1" />{hovered.committed} committed</span>
            <span><i className="swatch-box" data-series="2" />{hovered.completed} completed</span>
          </div>
        ) : null}
      </div>
      <TableView caption="Velocity by sprint" head={["Sprint", "Committed", "Completed"]} rows={sprints.map((s) => [s.name, s.committed, s.completed])} />
    </figure>
  );
}

/** A horizontal stacked bar of counts, for status and type breakdowns. */
export function BreakdownBar({ parts, label }: { parts: { name: string; value: number; color: string }[]; label: string }) {
  const total = parts.reduce((sum, part) => sum + part.value, 0);
  return (
    <div className="breakdown" role="img" aria-label={`${label}: ${parts.map((p) => `${p.name} ${p.value}`).join(", ")}`}>
      <div className="breakdown-bar">
        {parts.filter((p) => p.value > 0).map((part) => (
          <span key={part.name} style={{ flexGrow: part.value, background: part.color }} title={`${part.name}: ${part.value}`} />
        ))}
        {total === 0 ? <span style={{ flexGrow: 1, background: "var(--chip)" }} /> : null}
      </div>
      <ul className="breakdown-legend">
        {parts.map((part) => (
          <li key={part.name}>
            <i style={{ background: part.color }} />
            {part.name}
            <strong>{part.value}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}

const flowSeries = [
  { key: "done", name: "Done", series: "2" },
  { key: "in_progress", name: "In progress", series: "1" },
  { key: "todo", name: "To do", series: "3" },
] as const;

/** Cumulative flow (C40): issues in each kind of status at the end of each day, stacked. */
export function CumulativeFlowChart({ days }: { days: { on: string; todo: number; in_progress: number; done: number }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  if (days.length < 2) return <p className="muted">Needs at least two days of history to chart.</p>;
  const max = Math.max(1, ...days.map((d) => d.todo + d.in_progress + d.done));
  const yTicks = ticks(max);
  const top = yTicks[yTicks.length - 1]!;
  const x = (i: number) => pad.left + (i * (W - pad.left - pad.right)) / (days.length - 1);
  const y = (v: number) => pad.top + (1 - v / top) * (H - pad.top - pad.bottom);
  // Each band sits on the ones below it: done at the bottom, then in progress, then to do.
  const bands = flowSeries.map((band, b) => {
    const below = (d: (typeof days)[number]) => flowSeries.slice(0, b).reduce((sum, item) => sum + d[item.key], 0);
    const upper = days.map((d, i) => `${x(i)},${y(below(d) + d[band.key])}`);
    const lower = days.map((d, i) => `${x(i)},${y(below(d))}`).reverse();
    return { ...band, d: `M${upper.join("L")}L${lower.join("L")}Z` };
  });
  const labelEvery = Math.ceil(days.length / 7);
  const hovered = hover !== null ? days[hover] : null;
  const step = (W - pad.left - pad.right) / (days.length - 1);
  return (
    <figure className="chart">
      <div className="chart-legend">
        {[...flowSeries].reverse().map((band) => (
          <span key={band.key}><i className="swatch-box" data-series={band.series} />{band.name}</span>
        ))}
      </div>
      <div className="chart-frame">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Cumulative flow: issues to do, in progress and done at the end of each day">
          {yTicks.map((v) => (
            <g key={v}>
              <line x1={pad.left} x2={W - pad.right} y1={y(v)} y2={y(v)} className="chart-grid" />
              <text x={pad.left - 8} y={y(v)} className="chart-axis" textAnchor="end" dominantBaseline="middle">{v}</text>
            </g>
          ))}
          {days.map((d, i) => (i % labelEvery === 0 || i === days.length - 1 ? <text key={d.on} x={x(i)} y={H - 8} className="chart-axis" textAnchor="middle">{formatDay(d.on)}</text> : null))}
          {bands.map((band) => <path key={band.key} d={band.d} className="chart-band" data-series={band.series} />)}
          {hover !== null ? <line x1={x(hover)} x2={x(hover)} y1={pad.top} y2={y(0)} className="chart-crosshair" /> : null}
          {days.map((d, i) => (
            <rect key={d.on} x={x(i) - step / 2} y={pad.top} width={step} height={H - pad.top - pad.bottom} fill="transparent" onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} />
          ))}
        </svg>
        {hovered ? (
          <div className="chart-tip" style={{ left: `${(x(hover!) / W) * 100}%` }}>
            <strong>{formatDay(hovered.on)}</strong>
            {[...flowSeries].reverse().map((band) => (
              <span key={band.key}><i className="swatch-box" data-series={band.series} />{hovered[band.key]} {band.name.toLowerCase()}</span>
            ))}
          </div>
        ) : null}
      </div>
      <TableView caption="Cumulative flow by day" head={["Day", "To do", "In progress", "Done"]} rows={days.map((d) => [formatDay(d.on), d.todo, d.in_progress, d.done])} />
    </figure>
  );
}

/** Issues opened and finished each week (C40), as paired bars. */
export function CreatedResolvedChart({ weeks }: { weeks: { week: string; created: number; resolved: number }[] }) {
  return (
    <PairedBars
      label="Created and resolved issues per week"
      legend={["Created", "Resolved"]}
      groups={weeks.map((w) => ({ name: `Week of ${formatDay(w.week)}`, short: formatDay(w.week), a: w.created, b: w.resolved }))}
      empty="No issues were opened or finished in this time."
    />
  );
}

function PairedBars({ label, legend, groups, empty }: { label: string; legend: [string, string]; groups: { name: string; short: string; a: number; b: number }[]; empty: string }) {
  const [hover, setHover] = useState<number | null>(null);
  if (!groups.some((g) => g.a || g.b)) return <p className="muted">{empty}</p>;
  const max = Math.max(1, ...groups.flatMap((g) => [g.a, g.b]));
  const yTicks = ticks(max);
  const top = yTicks[yTicks.length - 1]!;
  const inner = W - pad.left - pad.right;
  const group = inner / groups.length;
  const bar = Math.max(4, Math.min(28, (group - 16) / 2));
  const y = (v: number) => pad.top + (1 - v / top) * (H - pad.top - pad.bottom);
  const base = y(0);
  const r = Math.min(4, bar / 2);
  const shape = (bx: number, v: number) => {
    const ty = y(v);
    if (v === 0) return "";
    if (base - ty < r) return `M${bx},${base}V${ty}H${bx + bar}V${base}Z`;
    return `M${bx},${base}V${ty + r}Q${bx},${ty} ${bx + r},${ty}H${bx + bar - r}Q${bx + bar},${ty} ${bx + bar},${ty + r}V${base}Z`;
  };
  const labelEvery = Math.ceil(groups.length / 8);
  const hovered = hover !== null ? groups[hover] : null;
  return (
    <figure className="chart">
      <div className="chart-legend">
        <span><i className="swatch-box" data-series="1" />{legend[0]}</span>
        <span><i className="swatch-box" data-series="2" />{legend[1]}</span>
      </div>
      <div className="chart-frame">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
          {yTicks.map((v) => (
            <g key={v}>
              <line x1={pad.left} x2={W - pad.right} y1={y(v)} y2={y(v)} className="chart-grid" />
              <text x={pad.left - 8} y={y(v)} className="chart-axis" textAnchor="end" dominantBaseline="middle">{v}</text>
            </g>
          ))}
          {groups.map((g, i) => {
            const cx = pad.left + group * i + group / 2;
            return (
              <g key={g.name} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
                <rect x={pad.left + group * i} y={pad.top} width={group} height={base - pad.top} fill={hover === i ? "var(--hover)" : "transparent"} />
                <path d={shape(cx - bar - 1, g.a)} className="chart-bar" data-series="1" />
                <path d={shape(cx + 1, g.b)} className="chart-bar" data-series="2" />
                {i % labelEvery === 0 ? <text x={cx} y={H - 8} className="chart-axis" textAnchor="middle">{g.short}</text> : null}
              </g>
            );
          })}
        </svg>
        {hovered ? (
          <div className="chart-tip" style={{ left: `${((pad.left + group * hover! + group / 2) / W) * 100}%` }}>
            <strong>{hovered.name}</strong>
            <span><i className="swatch-box" data-series="1" />{hovered.a} {legend[0].toLowerCase()}</span>
            <span><i className="swatch-box" data-series="2" />{hovered.b} {legend[1].toLowerCase()}</span>
          </div>
        ) : null}
      </div>
      <TableView caption={label} head={["Week", ...legend]} rows={groups.map((g) => [g.short, g.a, g.b])} />
    </figure>
  );
}

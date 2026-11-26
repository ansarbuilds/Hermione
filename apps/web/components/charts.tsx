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

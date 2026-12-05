"use client";

import { useEffect } from "react";

/**
 * The depth layer: surfaces that answer the pointer.
 *
 * One delegated listener for the whole app. Over a surface it writes
 * `--mx`/`--my` (pointer position in px, for the light) and, on tilting
 * surfaces, `--rx`/`--ry` (the lean toward the pointer). CSS does the rest
 * (globals.css, "depth layer"). Off for touch, while dragging, and whenever
 * motion is reduced.
 */
const LIT = ".card, .epic-row, .backlog-panel, .table-scroll, .dash-card";
const TILT = ".card, .epic-row:not([data-open])";
const MAX_TILT = 5; // degrees at the edge

function motionAllowed() {
  const root = document.documentElement;
  if (root.dataset.motion === "reduced") return false;
  if (root.dataset.motion === "full") return true;
  return !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function DepthField() {
  useEffect(() => {
    const fine = window.matchMedia("(hover: hover) and (pointer: fine)");
    let current: HTMLElement | null = null;
    let frame = 0;
    let last: PointerEvent | null = null;

    const release = (el: HTMLElement) => {
      el.removeAttribute("data-lit");
      el.style.setProperty("--rx", "0deg");
      el.style.setProperty("--ry", "0deg");
    };

    const paint = () => {
      frame = 0;
      const event = last;
      if (!event) return;
      const target = event.target instanceof Element ? (event.target.closest(LIT) as HTMLElement | null) : null;
      const busy = document.querySelector('.board[data-dragging="true"], .card[data-grabbed="true"], .card.is-dragging');
      const next = target && !busy && fine.matches && motionAllowed() ? target : null;
      if (current && current !== next) release(current);
      current = next;
      if (!next) return;
      const box = next.getBoundingClientRect();
      const x = event.clientX - box.left;
      const y = event.clientY - box.top;
      next.style.setProperty("--mx", `${x.toFixed(1)}px`);
      next.style.setProperty("--my", `${y.toFixed(1)}px`);
      if (next.matches(TILT)) {
        const px = x / box.width - 0.5;
        const py = y / box.height - 0.5;
        next.style.setProperty("--rx", `${(-py * MAX_TILT * 1.4).toFixed(2)}deg`);
        next.style.setProperty("--ry", `${(px * MAX_TILT * 2).toFixed(2)}deg`);
      }
      if (!next.hasAttribute("data-lit")) next.setAttribute("data-lit", "");
    };

    const onMove = (event: PointerEvent) => {
      if (event.pointerType !== "mouse" && event.pointerType !== "pen") return;
      last = event;
      if (!frame) frame = requestAnimationFrame(paint);
    };
    const onLeave = () => {
      last = null;
      if (current) release(current);
      current = null;
    };
    const onDown = () => {
      // A press or a drag start settles the card flat, so it lifts cleanly.
      if (current?.matches(TILT)) release(current);
    };

    document.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerdown", onDown, { passive: true });
    document.addEventListener("dragstart", onLeave);
    document.documentElement.addEventListener("pointerleave", onLeave);
    window.addEventListener("blur", onLeave);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("dragstart", onLeave);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      window.removeEventListener("blur", onLeave);
      if (current) release(current);
    };
  }, []);
  return null;
}

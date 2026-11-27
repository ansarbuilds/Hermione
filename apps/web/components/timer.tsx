"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { logWork } from "@/app/w/[workspace]/issues/work-actions";
import { Icon } from "./icons";
import { useAction } from "./use-action";

/**
 * A start/stop timer for time tracking (C22). One runs at a time, on this
 * device; stopping it logs the time on the issue. It survives reloads and
 * shows in the top bar wherever you are.
 */
export type RunningTimer = { slug: string; issueId: string; key: string; startedAt: number };

const storageKey = "hermione.timer";
const changed = "hermione:timer";

export function readTimer(): RunningTimer | null {
  try {
    return JSON.parse(localStorage.getItem(storageKey) ?? "null") as RunningTimer | null;
  } catch {
    return null;
  }
}

function writeTimer(timer: RunningTimer | null) {
  try {
    if (timer) localStorage.setItem(storageKey, JSON.stringify(timer));
    else localStorage.removeItem(storageKey);
  } catch {}
  window.dispatchEvent(new Event(changed));
}

export function elapsed(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${h ? `${h}:` : ""}${String(m).padStart(h ? 2 : 1, "0")}:${String(s).padStart(2, "0")}`;
}

function useTimer() {
  const [timer, setTimer] = useState<RunningTimer | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const sync = () => setTimer(readTimer());
    sync();
    window.addEventListener(changed, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(changed, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  useEffect(() => {
    if (!timer) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [timer]);
  return { timer, now };
}

function useStop() {
  const { run } = useAction();
  return async (timer: RunningTimer, note = "") => {
    const minutes = Math.max(1, Math.round((Date.now() - timer.startedAt) / 60000));
    writeTimer(null);
    const ok = await run(() => logWork(timer.slug, timer.issueId, `${minutes}m`, note || "Timer"), `${minutes} min logged on ${timer.key}.`);
    if (!ok) writeTimer(timer);
  };
}

/** Start or stop the timer for one issue. */
export function TimerButton({ slug, issueId, issueKey }: { slug: string; issueId: string; issueKey: string }) {
  const { timer, now } = useTimer();
  const stop = useStop();
  const mine = timer?.slug === slug && timer.issueId === issueId;
  if (mine) {
    return (
      <button type="button" className="button button-sm timer-running" onClick={() => void stop(timer)}>
        <Icon name="clock" size={14} /> Stop timer <span className="mono" aria-live="off">{elapsed(now - timer.startedAt)}</span>
      </button>
    );
  }
  return (
    <button
      type="button"
      className="button button-sm button-ghost"
      onClick={async () => {
        if (timer) await stop(timer);
        writeTimer({ slug, issueId, key: issueKey, startedAt: Date.now() });
      }}
      title={timer ? `Stops the timer on ${timer.key} and logs it first` : undefined}
    >
      <Icon name="clock" size={14} /> Start timer
    </button>
  );
}

/** The running timer, in the top bar. */
export function TimerChip() {
  const { timer, now } = useTimer();
  const stop = useStop();
  if (!timer) return null;
  return (
    <span className="timer-chip" role="status">
      <Icon name="clock" size={13} />
      <Link href={`/w/${timer.slug}/issues/${timer.key}`} className="mono">
        {timer.key}
      </Link>
      <span className="mono">{elapsed(now - timer.startedAt)}</span>
      <button type="button" className="text-button" onClick={() => void stop(timer)} aria-label={`Stop the timer on ${timer.key} and log the time`}>
        Stop
      </button>
    </span>
  );
}

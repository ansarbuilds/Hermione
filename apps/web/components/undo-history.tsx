"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { historyFor, jumpHistory } from "@/app/w/[workspace]/settings/actions";
import { formatTimestamp } from "@/lib/format";
import { Icon } from "./icons";
import { toast } from "./toaster";

type Step = { label: string; at: string | null };

/**
 * The undo history (C25): the last 30 changes, newest first. Pick one to go
 * back to just before it; steps you undid wait below and can be redone.
 * Opened from ⌘K or with ⌘⇧H.
 */
export function UndoHistory({ slug, revision }: { slug: string; revision: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [steps, setSteps] = useState<{ undo: Step[]; redo: Step[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const dialog = useRef<HTMLDivElement>(null);

  const load = useCallback(() => {
    void historyFor(slug).then((result) => {
      if (result.ok) setSteps(result.value);
    });
  }, [slug]);

  useEffect(() => {
    const show = () => setOpen(true);
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === "h") {
        event.preventDefault();
        setOpen((value) => !value);
      }
    };
    window.addEventListener("hermione:undo-history", show);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("hermione:undo-history", show);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  useEffect(() => {
    if (open) load();
  }, [open, load, revision]);

  useEffect(() => {
    if (open) requestAnimationFrame(() => dialog.current?.querySelector<HTMLElement>("button")?.focus());
  }, [open]);

  if (!open) return null;

  async function jump(direction: "undo" | "redo", count: number, label: string) {
    setBusy(true);
    const result = await jumpHistory(slug, direction, count);
    setBusy(false);
    if (!result.ok) {
      toast({ message: result.error, tone: "error" });
      return;
    }
    toast({ message: direction === "undo" ? `Went back to before “${label}”.` : `Redid up to “${label}”.`, tone: "success" });
    router.refresh();
    load();
  }

  return (
    <div className="palette-backdrop" onMouseDown={() => setOpen(false)}>
      <div
        ref={dialog}
        className="palette undo-history"
        role="dialog"
        aria-modal="true"
        aria-labelledby="undo-history-title"
        onMouseDown={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          if (event.key === "Escape") setOpen(false);
        }}
      >
        <header className="undo-head">
          <h2 id="undo-history-title">
            <Icon name="history" size={16} /> History
          </h2>
          <span className="muted">Pick a change to go back to just before it.</span>
          <button type="button" className="icon-button small" aria-label="Close" onClick={() => setOpen(false)}>
            <Icon name="plus" size={14} style={{ transform: "rotate(45deg)" }} />
          </button>
        </header>
        {!steps ? (
          <p className="muted undo-empty">Loading…</p>
        ) : !steps.undo.length && !steps.redo.length ? (
          <p className="muted undo-empty">Nothing to undo yet. Changes you make show up here.</p>
        ) : (
          <ol className="undo-list">
            {[...steps.redo].reverse().map((step, index, list) => (
              <li key={`redo-${index}`} data-undone>
                <button type="button" disabled={busy} onClick={() => void jump("redo", list.length - index, step.label)} aria-label={`Redo up to ${step.label}`}>
                  <span className="undo-label">{step.label}</span>
                  {step.at ? <time className="muted" dateTime={step.at}>{formatTimestamp(step.at)}</time> : null}
                  <span className="undo-tag">Undone, can redo</span>
                </button>
              </li>
            ))}
            <li className="undo-now" aria-hidden="true">
              <span>Now</span>
            </li>
            {steps.undo.map((step, index) => (
              <li key={`undo-${index}`}>
                <button type="button" disabled={busy} onClick={() => void jump("undo", index + 1, step.label)} aria-label={`Undo back to before ${step.label}${index ? ` (${index + 1} changes)` : ""}`}>
                  <span className="undo-label">{step.label}</span>
                  {step.at ? <time className="muted" dateTime={step.at}>{formatTimestamp(step.at)}</time> : null}
                  <span className="undo-tag">{index === 0 ? "Undo" : `Undo ${index + 1}`}</span>
                </button>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}

"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { IssueType, Priority } from "@hermione/domain";
import { setTriage, triage } from "@/app/w/[workspace]/triage/actions";
import { updateIssueField } from "@/app/w/[workspace]/issues/work-actions";
import { formatTimestamp } from "@/lib/format";
import { Icon, PriorityIcon, TypeIcon } from "./icons";
import { toast } from "./toaster";

type Item = { id: string; key: string; summary: string; type: IssueType; priority: Priority; assignee: string | null; reporter: string | null; createdAt: string; labels: string[] };

/** One key per decision: A accept, M take it, S snooze a week, D decline; J/K or arrows to move. */
export function TriageList({ slug, on, items, meId }: { slug: string; on: boolean; items: Item[]; meId?: string | null }) {
  const router = useRouter();
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(false);
  // Shown at once; the page catches up when it refreshes.
  const [enabled, setEnabled] = useState(on);
  const current = items[Math.min(active, items.length - 1)];

  async function decide(item: Item | undefined, decision: "accept" | "snooze" | "decline" | "take") {
    if (!item || busy) return;
    setBusy(true);
    const result =
      decision === "take"
        ? await updateIssueField(slug, item.id, "assigneeId", meId ?? "").then((assigned) => (assigned.ok ? triage(slug, [item.id], "accept") : assigned))
        : await triage(slug, [item.id], decision);
    setBusy(false);
    if (!result.ok) {
      toast({ message: result.error, tone: "error" });
      return;
    }
    toast({ message: `${item.key} ${decision === "accept" ? "accepted" : decision === "take" ? "is yours" : decision === "snooze" ? "snoozed for a week" : "declined and archived"}.`, tone: "success" });
    router.refresh();
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.metaKey || event.ctrlKey || event.altKey || target?.closest("input, textarea, select, [contenteditable='true']")) return;
      const key = event.key.toLowerCase();
      if (key === "j" || key === "arrowdown") setActive((value) => Math.min(value + 1, items.length - 1));
      else if (key === "k" || key === "arrowup") setActive((value) => Math.max(value - 1, 0));
      else if (key === "a") void decide(current, "accept");
      else if (key === "m") void decide(current, "take");
      else if (key === "s") void decide(current, "snooze");
      else if (key === "d") void decide(current, "decline");
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div className="triage-page">
      <label className="toggle-row">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(event) => {
            const value = event.target.checked;
            setEnabled(value);
            void setTriage(slug, value).then((result) => {
              if (result.ok) router.refresh();
              else {
                setEnabled(!value);
                toast({ message: result.error, tone: "error" });
              }
            });
          }}
        />
        <span>
          <strong>Capture into Triage</strong>
          <span className="muted">Issues made from ⌘K go here first, off the board and backlog, until you accept them.</span>
        </span>
      </label>
      {items.length === 0 ? (
        <div className="empty-state">
          <strong>All sorted.</strong>
          <p>{enabled ? "Type anything in ⌘K and choose Create to capture an issue here." : "Turn on Capture into Triage to sort quick captures before they reach the backlog."}</p>
        </div>
      ) : (
        <>
          <p className="muted triage-keys">
            <kbd>A</kbd> accept · <kbd>M</kbd> take it · <kbd>S</kbd> snooze a week · <kbd>D</kbd> decline · <kbd>J</kbd>/<kbd>K</kbd> move
          </p>
          <ol className="triage-list" aria-label="Issues to sort">
            {items.map((item, index) => (
              <li key={item.id} aria-current={item === current ? "true" : undefined} onMouseEnter={() => setActive(index)}>
                <span className="triage-main">
                  <TypeIcon type={item.type} />
                  <PriorityIcon priority={item.priority} />
                  <Link href={`/w/${slug}/issues/${item.key}`} className="triage-summary">
                    <span className="mono muted">{item.key}</span> {item.summary}
                  </Link>
                  {item.labels.map((label) => (
                    <span key={label} className="chip">
                      {label}
                    </span>
                  ))}
                </span>
                <span className="muted triage-meta">
                  {item.reporter ? `${item.reporter}, ` : ""}
                  {formatTimestamp(item.createdAt)}
                  {item.assignee ? ` · for ${item.assignee}` : ""}
                </span>
                <span className="triage-actions">
                  <button type="button" className="button button-sm" onClick={() => void decide(item, "accept")} title="Accept (A)">
                    <Icon name="check" size={13} /> Accept
                  </button>
                  <button type="button" className="button button-sm button-ghost" onClick={() => void decide(item, "take")} title="Assign to me and accept (M)">
                    Take
                  </button>
                  <button type="button" className="button button-sm button-ghost" onClick={() => void decide(item, "snooze")} title="Snooze a week (S)">
                    Snooze
                  </button>
                  <button type="button" className="button button-sm button-ghost" onClick={() => void decide(item, "decline")} title="Decline and archive (D)">
                    Decline
                  </button>
                </span>
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  );
}

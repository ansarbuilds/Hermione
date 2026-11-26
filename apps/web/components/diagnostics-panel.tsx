"use client";

import { useState } from "react";
import { diagnostics } from "@/app/diagnostics-actions";
import { toast } from "./toaster";

/** Build the diagnostics report, show it, and copy it for a bug report. */
export function DiagnosticsPanel() {
  const [report, setReport] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function build() {
    setPending(true);
    const result = await diagnostics();
    setPending(false);
    if (!result.ok) return toast({ message: result.error, tone: "error" });
    setReport(result.value);
    try {
      await navigator.clipboard.writeText(result.value);
      toast({ message: "Diagnostics copied. Paste them into your bug report.", tone: "success" });
    } catch {
      toast({ message: "Select the text below and copy it.", tone: "default" });
    }
  }

  return (
    <div className="diagnostics">
      <div className="toggle-row">
        <span>
          <strong>Diagnostics</strong>
          <span className="muted">Version, system, counts and Hermione&apos;s recent error log. No issue titles, page text or keys. Read it before you share it.</span>
        </span>
        <button type="button" className="button button-sm button-ghost" disabled={pending} onClick={build}>
          {pending ? "Collecting…" : "Copy diagnostics"}
        </button>
      </div>
      {report ? <textarea className="diagnostics-text" readOnly value={report} aria-label="Diagnostics report" rows={12} onFocus={(event) => event.currentTarget.select()} /> : null}
    </div>
  );
}

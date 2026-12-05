"use client";

import type { IssueType } from "@hermione/domain";
import { useState } from "react";
import { captureIssue } from "@/app/desktop-actions";
import { typeLabel } from "@/lib/format";
import { Icon, TypeIcon } from "./icons";
import { Select } from "./select";

export function CaptureForm({ workspaces, initial }: { workspaces: { slug: string; name: string; key: string }[]; initial: string }) {
  const [slug, setSlug] = useState(initial);
  const [summary, setSummary] = useState(() => {
    if (typeof window === "undefined") return "";
    const params = new URLSearchParams(window.location.search);
    return (params.get("text") ?? params.get("summary") ?? "").slice(0, 255);
  });
  const [type, setType] = useState<IssueType>("task");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function save() {
    setPending(true);
    setError(null);
    const result = await captureIssue(slug, summary, type);
    setPending(false);
    if (!result.ok) return setError(result.error);
    location.href = "/capture/done";
  }

  return (
    <form
      className="capture-form"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
      onKeyDown={(event) => event.key === "Escape" && (location.href = "/capture/done")}
    >
      <label className="capture-input">
        <Icon name="plus" size={18} />
        <input autoFocus value={summary} onChange={(event) => setSummary(event.target.value)} placeholder="What needs doing?" aria-label="Summary" maxLength={255} />
      </label>
      <div className="capture-row">
        <Select label="Project" value={slug} onChange={setSlug} options={workspaces.map((item) => ({ value: item.slug, label: item.name, hint: item.key }))} />
        <Select
          label="Type"
          value={type}
          onChange={(value) => setType(value as IssueType)}
          options={(["task", "story", "bug", "epic"] as IssueType[]).map((item) => ({ value: item, label: typeLabel[item], icon: <TypeIcon type={item} /> }))}
        />
        <button type="submit" className="button" disabled={pending || !summary.trim()}>
          {pending ? "Saving…" : "Save"} <kbd>↵</kbd>
        </button>
      </div>
      {error ? <p className="form-error" role="alert">{error}</p> : <p className="muted">Goes to the top of the backlog, assigned to you. Esc closes.</p>}
    </form>
  );
}

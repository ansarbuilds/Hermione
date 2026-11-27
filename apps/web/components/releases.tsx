"use client";

import { EmptyArt } from "./illustrations";
import Link from "next/link";
import { useState } from "react";
import type { IssueType } from "@hermione/domain";
import { deleteRelease, saveRelease, setReleased } from "@/app/w/[workspace]/sprints/actions";
import { formatDay } from "@/lib/format";
import { Icon, TypeIcon } from "./icons";
import { useAction } from "./use-action";

export type ReleaseView = {
  id: string;
  name: string;
  description: string;
  releaseOn: string | null;
  released: boolean;
  issues: { id: string; key: string; summary: string; type: IssueType; done: boolean; statusKey: string; statusName: string }[];
};

function ReleaseForm({ initial, onSubmit, onCancel, label }: { initial: { name: string; description: string; releaseOn: string }; onSubmit: (v: { name: string; description: string; releaseOn: string }) => Promise<unknown>; onCancel: () => void; label: string }) {
  const [value, setValue] = useState(initial);
  return (
    <form className="sprint-form" onSubmit={async (event) => { event.preventDefault(); await onSubmit(value); }}>
      <label className="field">
        <span>Name</span>
        <input required value={value.name} placeholder="v1.0" onChange={(event) => setValue({ ...value, name: event.target.value })} />
      </label>
      <label className="field">
        <span>Release date</span>
        <input type="date" value={value.releaseOn} onChange={(event) => setValue({ ...value, releaseOn: event.target.value })} />
      </label>
      <label className="field field-wide">
        <span>Description</span>
        <input value={value.description} placeholder="What ships in it" onChange={(event) => setValue({ ...value, description: event.target.value })} />
      </label>
      <div className="form-actions field-wide">
        <button type="submit" className="button button-sm">{label}</button>
        <button type="button" className="button button-sm button-ghost" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

export function Releases({ slug, releases, canManage }: { slug: string; releases: ReleaseView[]; canManage: boolean }) {
  const { run } = useAction();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const today = new Date().toISOString().slice(0, 10);

  return (
    <div className="releases">
      {releases.length === 0 && !creating ? (
        <div className="empty-state">
          <EmptyArt kind="release" />
          <strong>No releases yet.</strong>
          <p>A release groups the issues that ship together. Create one, then set it on issues from their Details panel.</p>
        </div>
      ) : null}
      {releases.map((release) => {
        const done = release.issues.filter((issue) => issue.done).length;
        const percent = release.issues.length ? Math.round((done / release.issues.length) * 100) : 0;
        const late = !release.released && release.releaseOn && release.releaseOn < today;
        return (
          <section key={release.id} className="plan-card release" data-released={release.released}>
            {editing === release.id ? (
              <ReleaseForm
                label="Save"
                initial={{ name: release.name, description: release.description, releaseOn: release.releaseOn ?? "" }}
                onCancel={() => setEditing(null)}
                onSubmit={async (value) => {
                  const ok = await run(() => saveRelease(slug, { id: release.id, ...value }), "Release saved.");
                  if (ok) setEditing(null);
                }}
              />
            ) : (
              <header className="plan-head">
                <div>
                  <h2>
                    <Icon name="flag" size={16} />
                    {release.name}
                    <span className="plan-state" data-state={release.released ? "released" : late ? "late" : "future"}>
                      {release.released ? "Released" : late ? "Overdue" : "Unreleased"}
                    </span>
                  </h2>
                  <p className="muted">
                    {release.releaseOn ? formatDay(release.releaseOn) : "No date"} · {done} of {release.issues.length} issues done
                    {release.description ? ` · ${release.description}` : ""}
                  </p>
                </div>
                {canManage ? (
                  <div className="plan-actions">
                    <button type="button" className="button button-sm" onClick={() => run(() => setReleased(slug, release.id, !release.released), release.released ? "Marked unreleased." : `${release.name} released.`)}>
                      {release.released ? "Mark unreleased" : "Release"}
                    </button>
                    <button type="button" className="button button-sm button-ghost" onClick={() => setEditing(release.id)}>Edit</button>
                    {confirm === release.id ? (
                      <span className="confirm">
                        Delete? Issues keep everything else.
                        <button type="button" className="button button-sm button-danger" onClick={() => run(() => deleteRelease(slug, release.id), "Release deleted.")}>Delete</button>
                        <button type="button" className="button button-sm button-ghost" onClick={() => setConfirm(null)}>Keep</button>
                      </span>
                    ) : (
                      <button type="button" className="button button-sm button-ghost danger-text" onClick={() => setConfirm(release.id)}>Delete</button>
                    )}
                  </div>
                ) : null}
              </header>
            )}
            <span className="progress" role="img" aria-label={`${percent}% done`}>
              <span style={{ width: `${percent}%` }} />
            </span>
            {release.issues.length ? (
              <ul className="checklist">
                {release.issues.map((issue) => (
                  <li key={issue.id} data-done={issue.done}>
                    <TypeIcon type={issue.type} size={14} />
                    <Link className="mono" href={`/w/${slug}/issues/${issue.key}`}>{issue.key}</Link>
                    <span className="checklist-text">{issue.summary}</span>
                    <span className="status" data-status={issue.statusKey}>{issue.statusName}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="plan-empty">No issues in this release yet.</p>
            )}
          </section>
        );
      })}
      {canManage ? (
        creating ? (
          <section className="plan-card">
            <ReleaseForm
              label="Create release"
              initial={{ name: "", description: "", releaseOn: "" }}
              onCancel={() => setCreating(false)}
              onSubmit={async (value) => {
                const ok = await run(() => saveRelease(slug, value), "Release created.");
                if (ok) setCreating(false);
              }}
            />
          </section>
        ) : (
          <button type="button" className="plan-new" onClick={() => setCreating(true)}>
            <Icon name="plus" size={16} /> New release
          </button>
        )
      ) : null}
    </div>
  );
}

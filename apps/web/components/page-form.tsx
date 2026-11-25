"use client";

import Link from "next/link";
import { useActionState } from "react";
import type { Page } from "@hermione/domain";

type FormState = { error: string | null; values?: Record<string, string>; attempt?: number };

export function PageForm({
  action,
  page,
  parents,
  defaultParentId,
  cancelHref,
  submitLabel,
}: {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  page?: Page;
  parents: { id: string; label: string }[];
  defaultParentId?: string | null;
  cancelHref: string;
  submitLabel: string;
}) {
  const [state, formAction, pending] = useActionState(action, { error: null });
  // After a failed save, show what was typed rather than the original values.
  const typed = state.values;
  const pick = (name: string, fallback: string | null | undefined) => (typed ? typed[name] ?? "" : fallback ?? "");

  return (
    <form action={formAction} className="issue-form" key={state.attempt ?? 0}>
      {state.error ? (
        <p className="form-error" role="alert">
          {state.error}
        </p>
      ) : null}
      <label className="field field-wide">
        <span>Title</span>
        <input name="title" required maxLength={200} defaultValue={pick("title", page?.title)} autoFocus />
      </label>
      <label className="field field-wide">
        <span>Parent page</span>
        <select name="parentId" defaultValue={pick("parentId", page ? page.parentId : defaultParentId)}>
          <option value="">None (top level)</option>
          {parents.map((parent) => (
            <option key={parent.id} value={parent.id}>
              {parent.label}
            </option>
          ))}
        </select>
      </label>
      <label className="field field-wide">
        <span>Content</span>
        <textarea name="body" rows={20} defaultValue={pick("body", page?.body)} placeholder="Markdown is supported." />
      </label>
      <div className="form-actions field-wide">
        <button type="submit" className="button" disabled={pending}>
          {pending ? "Saving…" : submitLabel}
        </button>
        <Link href={cancelHref} className="button button-ghost">
          Cancel
        </Link>
      </div>
    </form>
  );
}

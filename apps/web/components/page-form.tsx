"use client";

import Link from "next/link";
import { useActionState } from "react";
import type { Page } from "@hermione/domain";
import { Icon } from "./icons";
import { MarkdownEditor } from "./markdown-editor";
import { Select } from "./select";

type FormState = { error: string | null; values?: Record<string, string>; attempt?: number };

export function PageForm({
  action,
  page,
  parents,
  defaultParentId,
  template,
  cancelHref,
  submitLabel,
}: {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  page?: Page;
  parents: { id: string; label: string }[];
  defaultParentId?: string | null;
  template?: { title: string; body: string; icon: string | null };
  cancelHref: string;
  submitLabel: string;
}) {
  const [state, formAction, pending] = useActionState(action, { error: null });
  // After a failed save, show what was typed rather than the original values.
  const typed = state.values;
  const pick = (name: string, fallback: string | null | undefined) => (typed ? typed[name] ?? "" : fallback ?? "");

  return (
    <form action={formAction} className="form-grid" key={state.attempt ?? 0}>
      {state.error ? (
        <p className="form-error" role="alert">
          {state.error}
        </p>
      ) : null}
      {template?.icon ? <input type="hidden" name="icon" value={template.icon} /> : null}
      <label className="field field-wide">
        <span>Title</span>
        <input name="title" required maxLength={200} defaultValue={pick("title", page?.title ?? template?.title)} autoFocus />
      </label>
      <div className="field field-wide">
        <span>Parent page</span>
        <Select
          name="parentId"
          label="Parent page"
          defaultValue={pick("parentId", page ? page.parentId : defaultParentId)}
          options={[
            { value: "", label: "None (top level)", icon: <Icon name="book" /> },
            ...parents.map((parent) => ({ value: parent.id, label: parent.label, icon: <Icon name="file" /> })),
          ]}
        />
      </div>
      <div className="field field-wide">
        <span>Content</span>
        <MarkdownEditor name="body" label="Content" defaultValue={pick("body", page?.body ?? template?.body)} rows={22} allowSplit />
      </div>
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

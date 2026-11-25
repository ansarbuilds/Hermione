"use client";

import Link from "next/link";
import { useActionState } from "react";
import type { Issue, IssueType, Priority } from "@hermione/domain";
import { priorityLabel, typeLabel } from "@/lib/format";

type Option = { id: string; label: string };
type FormState = { error: string | null; values?: Record<string, string>; attempt?: number };

export interface IssueFormProps {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  issue?: Issue;
  statuses: Option[];
  users: Option[];
  parents: Option[];
  sprint: Option | null;
  cancelHref: string;
  submitLabel: string;
}

const types: IssueType[] = ["story", "task", "bug", "epic", "subtask"];
const priorities: Priority[] = ["highest", "high", "medium", "low", "lowest"];

export function IssueForm({ action, issue, statuses, users, parents, sprint, cancelHref, submitLabel }: IssueFormProps) {
  const [state, formAction, pending] = useActionState(action, { error: null });
  // After a failed save, show what was typed rather than the original values.
  const typed = state.values;
  const pick = (name: string, fallback: string | number | null | undefined) =>
    typed ? typed[name] ?? "" : fallback ?? "";

  return (
    <form action={formAction} className="issue-form" key={state.attempt ?? 0}>
      {state.error ? (
        <p className="form-error" role="alert">
          {state.error}
        </p>
      ) : null}
      <label className="field field-wide">
        <span>Summary</span>
        <input name="summary" required maxLength={255} defaultValue={pick("summary", issue?.summary)} autoFocus />
      </label>
      <label className="field">
        <span>Type</span>
        <select name="type" defaultValue={pick("type", issue?.type ?? "story")}>
          {types.map((type) => (
            <option key={type} value={type}>
              {typeLabel[type]}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Priority</span>
        <select name="priority" defaultValue={pick("priority", issue?.priority ?? "medium")}>
          {priorities.map((priority) => (
            <option key={priority} value={priority}>
              {priorityLabel[priority]}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Status</span>
        <select name="statusId" defaultValue={pick("statusId", issue?.statusId ?? statuses[0]?.id)}>
          {statuses.map((status) => (
            <option key={status.id} value={status.id}>
              {status.label}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Assignee</span>
        <select name="assigneeId" defaultValue={pick("assigneeId", issue?.assigneeId ?? "")}>
          <option value="">Unassigned</option>
          {users.map((user) => (
            <option key={user.id} value={user.id}>
              {user.label}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Sprint</span>
        <select name="sprintId" defaultValue={pick("sprintId", issue ? issue.sprintId ?? "" : "")}>
          <option value="">Backlog</option>
          {sprint ? <option value={sprint.id}>{sprint.label}</option> : null}
        </select>
      </label>
      <label className="field">
        <span>Parent</span>
        <select name="parentId" defaultValue={pick("parentId", issue?.parentId ?? "")}>
          <option value="">None</option>
          {parents.map((parent) => (
            <option key={parent.id} value={parent.id}>
              {parent.label}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Story points</span>
        <input name="storyPoints" type="number" min={0} max={100} step={1} defaultValue={pick("storyPoints", issue?.storyPoints ?? "")} />
      </label>
      <label className="field">
        <span>Due date</span>
        <input name="dueOn" type="date" defaultValue={pick("dueOn", issue?.dueOn?.slice(0, 10) ?? "")} />
      </label>
      <label className="field field-wide">
        <span>Labels</span>
        <input name="labels" placeholder="Comma separated, e.g. design, api" defaultValue={pick("labels", issue?.labels.join(", "))} />
      </label>
      <label className="field field-wide">
        <span>Description</span>
        <textarea name="description" rows={10} defaultValue={pick("description", issue?.description)} placeholder="Markdown is supported." />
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

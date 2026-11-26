"use client";

import Link from "next/link";
import { useActionState } from "react";
import type { Issue, IssueType, Priority } from "@hermione/domain";
import { priorityLabel, typeLabel } from "@/lib/format";
import { Avatar } from "./avatar";
import { Icon, PriorityIcon, TypeIcon } from "./icons";
import { MarkdownEditor } from "./markdown-editor";
import { Select } from "./select";

type Option = { id: string; label: string; key?: string };
type FormState = { error: string | null; values?: Record<string, string>; attempt?: number };

export interface IssueFormProps {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  issue?: Issue;
  statuses: Option[];
  users: Option[];
  parents: Option[];
  sprint: Option | null;
  sprints: Option[];
  cancelHref: string;
  submitLabel: string;
}

const types: IssueType[] = ["story", "task", "bug", "epic", "subtask"];
const priorities: Priority[] = ["highest", "high", "medium", "low", "lowest"];

export function IssueForm({ action, issue, statuses, users, parents, sprints, cancelHref, submitLabel }: IssueFormProps) {
  const [state, formAction, pending] = useActionState(action, { error: null });
  // After a failed save, show what was typed rather than the original values.
  const typed = state.values;
  const pick = (name: string, fallback: string | number | null | undefined) =>
    String(typed ? typed[name] ?? "" : fallback ?? "");

  return (
    <form action={formAction} className="form-grid" key={state.attempt ?? 0}>
      {state.error ? (
        <p className="form-error" role="alert">
          {state.error}
        </p>
      ) : null}
      <label className="field field-wide">
        <span>Summary</span>
        <input name="summary" required maxLength={255} defaultValue={pick("summary", issue?.summary)} autoFocus />
      </label>
      <div className="field">
        <span>Type</span>
        <Select
          name="type"
          label="Type"
          defaultValue={pick("type", issue?.type ?? "story")}
          options={types.map((type) => ({ value: type, label: typeLabel[type], icon: <TypeIcon type={type} /> }))}
        />
      </div>
      <div className="field">
        <span>Priority</span>
        <Select
          name="priority"
          label="Priority"
          defaultValue={pick("priority", issue?.priority ?? "medium")}
          options={priorities.map((priority) => ({
            value: priority,
            label: priorityLabel[priority],
            icon: <PriorityIcon priority={priority} />,
          }))}
        />
      </div>
      <div className="field">
        <span>Status</span>
        <Select
          name="statusId"
          label="Status"
          defaultValue={pick("statusId", issue?.statusId ?? statuses[0]?.id)}
          options={statuses.map((status) => ({
            value: status.id,
            label: status.label,
            icon: <span className="dot" data-status={status.key} />,
          }))}
        />
      </div>
      <div className="field">
        <span>Assignee</span>
        <Select
          name="assigneeId"
          label="Assignee"
          defaultValue={pick("assigneeId", issue?.assigneeId ?? "")}
          options={[
            { value: "", label: "Unassigned", icon: <Avatar name={null} size={20} /> },
            ...users.map((user) => ({ value: user.id, label: user.label, icon: <Avatar name={user.label} size={20} label="" /> })),
          ]}
        />
      </div>
      <div className="field">
        <span>Sprint</span>
        <Select
          name="sprintId"
          label="Sprint"
          defaultValue={pick("sprintId", issue ? issue.sprintId ?? "" : "")}
          options={[
            { value: "", label: "Backlog", icon: <Icon name="backlog" /> },
            ...sprints.map((item) => ({ value: item.id, label: item.label, icon: <Icon name="target" /> })),
          ]}
        />
      </div>
      <div className="field">
        <span>Parent</span>
        <Select
          name="parentId"
          label="Parent"
          defaultValue={pick("parentId", issue?.parentId ?? "")}
          options={[{ value: "", label: "None" }, ...parents.map((parent) => ({ value: parent.id, label: parent.label }))]}
        />
      </div>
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
      <div className="field field-wide">
        <span>Description</span>
        <MarkdownEditor name="description" label="Description" defaultValue={pick("description", issue?.description)} rows={10} />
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

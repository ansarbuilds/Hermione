"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useActionState, useMemo, useState } from "react";
import { issueTemplates, similarIssues, type IssueTemplate } from "@hermione/core";
import type { Issue, IssueType, Priority } from "@hermione/domain";
import { priorityLabel, typeLabel } from "@/lib/format";
import { Avatar } from "./avatar";
import { Icon, PriorityIcon, TypeIcon } from "./icons";
import { MarkdownEditor } from "./markdown-editor";
import { attachTo } from "./paste-files";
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
  /** The project, so images can be pasted into an existing issue's description. */
  slug?: string;
}

const types: IssueType[] = ["story", "task", "bug", "epic", "subtask"];
const priorities: Priority[] = ["highest", "high", "medium", "low", "lowest"];

export function IssueForm({ action, issue, statuses, users, parents, sprints, cancelHref, submitLabel, slug }: IssueFormProps) {
  const [state, formAction, pending] = useActionState(action, { error: null });
  const [template, setTemplate] = useState<IssueTemplate | null>(null);
  const [summary, setSummary] = useState(issue?.summary ?? "");
  // A new issue can start as a given type, like "New epic" on the Epics page (?type=epic).
  const asked = useSearchParams()?.get("type") as IssueType | null;
  const startType = issue?.type ?? (asked && types.includes(asked) ? asked : "story");
  // After a failed save, show what was typed rather than the original values.
  const typed = state.values;
  const preset: Record<string, string> = template ? { type: template.type, priority: template.priority, labels: template.labels.join(", "), description: template.description } : {};
  const pick = (name: string, fallback: string | number | null | undefined) =>
    String(typed ? typed[name] ?? "" : (preset[name] ?? fallback ?? ""));
  // Possible duplicates while typing a new issue (C5).
  const similar = useMemo(
    () => (issue || summary.trim().length < 6 ? [] : similarIssues(summary, parents.map((option) => ({ ...option, summary: option.label.replace(/^\S+\s/, "") })))),
    [issue, summary, parents],
  );

  return (
    <form action={formAction} className="form-grid" key={`${state.attempt ?? 0}-${template?.id ?? ""}`}>
      {state.error ? (
        <p className="form-error" role="alert">
          {state.error}
        </p>
      ) : null}
      {issue ? null : (
        <div className="field field-wide template-row" role="radiogroup" aria-label="Template">
          <span>Start from</span>
          <div className="template-chips">
            {[null, ...issueTemplates].map((item) => (
              <button key={item?.id ?? "blank"} type="button" role="radio" aria-checked={(template?.id ?? null) === (item?.id ?? null)} className="chip-button" onClick={() => setTemplate(item)}>
                {item ? <TypeIcon type={item.type} /> : null}
                {item?.name ?? "Blank"}
              </button>
            ))}
          </div>
        </div>
      )}
      <label className="field field-wide">
        <span>Summary</span>
        <input name="summary" required maxLength={255} defaultValue={typed ? pick("summary", summary) : summary} onChange={(event) => setSummary(event.target.value)} autoFocus />
        {similar.length ? (
          <span className="similar" role="status">
            Similar:{" "}
            {similar.map((item, at) => (
              <span key={item.id}>
                {at ? ", " : ""}
                <a href={`../issues/${item.label.split(" ")[0]}`} title={item.label}>
                  {item.label.length > 48 ? `${item.label.slice(0, 47)}…` : item.label}
                </a>
              </span>
            ))}
          </span>
        ) : null}
      </label>
      <div className="field">
        <span>Type</span>
        <Select
          name="type"
          label="Type"
          defaultValue={pick("type", startType)}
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
        <MarkdownEditor name="description" label="Description" defaultValue={pick("description", issue?.description)} rows={10} onFiles={issue && slug ? attachTo(slug, issue.id) : undefined} />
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

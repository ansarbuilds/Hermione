"use client";

import Link from "next/link";
import { useState } from "react";
import type { IssueType, Priority } from "@hermione/domain";
import { completeSprint, createSprint, deleteSprint, moveToSprint, startSprint, updateSprint } from "@/app/w/[workspace]/sprints/actions";
import { formatDay } from "@/lib/format";
import { Avatar } from "./avatar";
import { Icon, PriorityIcon, TypeIcon } from "./icons";
import { Select } from "./select";
import { useAction } from "./use-action";

export type PlanIssue = {
  id: string;
  key: string;
  summary: string;
  type: IssueType;
  priority: Priority;
  points: number | null;
  assigneeName: string | null;
  done: boolean;
  statusKey: string;
};

export type PlanSprint = {
  id: string;
  name: string;
  goal: string;
  state: "active" | "future";
  startsOn: string;
  endsOn: string;
  issues: PlanIssue[];
};

function SprintForm({
  initial,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial: { name: string; goal: string; startsOn: string; endsOn: string };
  submitLabel: string;
  onSubmit: (value: { name: string; goal: string; startsOn: string; endsOn: string }) => Promise<unknown>;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <form
      className="sprint-form"
      onSubmit={async (event) => {
        event.preventDefault();
        await onSubmit(value);
      }}
    >
      <label className="field">
        <span>Name</span>
        <input required value={value.name} onChange={(event) => setValue({ ...value, name: event.target.value })} />
      </label>
      <label className="field">
        <span>Starts</span>
        <input type="date" required value={value.startsOn} onChange={(event) => setValue({ ...value, startsOn: event.target.value })} />
      </label>
      <label className="field">
        <span>Ends</span>
        <input type="date" required value={value.endsOn} onChange={(event) => setValue({ ...value, endsOn: event.target.value })} />
      </label>
      <label className="field field-wide">
        <span>Goal</span>
        <input value={value.goal} placeholder="What this sprint should achieve" onChange={(event) => setValue({ ...value, goal: event.target.value })} />
      </label>
      <div className="form-actions field-wide">
        <button type="submit" className="button button-sm">{submitLabel}</button>
        <button type="button" className="button button-sm button-ghost" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

export function SprintPlanner({
  slug,
  sprints,
  backlog,
  canManage,
  canEdit,
}: {
  slug: string;
  sprints: PlanSprint[];
  backlog: PlanIssue[];
  canManage: boolean;
  canEdit: boolean;
}) {
  const { run } = useAction();
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [completing, setCompleting] = useState<string | null>(null);
  const [destination, setDestination] = useState("backlog");
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [backlogLimit, setBacklogLimit] = useState(150);

  const today = new Date();
  const lastEnd = sprints.map((sprint) => sprint.endsOn).sort().pop();
  const nextStart = lastEnd ? new Date(Date.parse(`${lastEnd}T00:00:00Z`) + 86400000) : today;
  const defaults = {
    name: `Sprint ${sprints.length + 1}`,
    goal: "",
    startsOn: nextStart.toISOString().slice(0, 10),
    endsOn: new Date(nextStart.getTime() + 13 * 86400000).toISOString().slice(0, 10),
  };

  function dropTarget(id: string, sprintId: string | null) {
    return {
      "data-over": over === id && dragging ? "true" : undefined,
      onDragOver: (event: React.DragEvent) => {
        if (!dragging || !canEdit) return;
        event.preventDefault();
        setOver(id);
      },
      onDragLeave: (event: React.DragEvent) => {
        if (!(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node)) setOver(null);
      },
      onDrop: (event: React.DragEvent) => {
        event.preventDefault();
        const issueId = dragging;
        setDragging(null);
        setOver(null);
        if (issueId) void run(() => moveToSprint(slug, [issueId], sprintId), sprintId ? "Planned into the sprint." : "Moved to the backlog.");
      },
    };
  }

  function issueList(issues: PlanIssue[]) {
    if (issues.length === 0) return <p className="plan-empty">Drag issues here.</p>;
    return (
      <ul className="plan-list">
        {issues.map((issue) => (
          <li
            key={issue.id}
            draggable={canEdit}
            data-dragging={dragging === issue.id}
            data-done={issue.done}
            onDragStart={(event) => {
              event.dataTransfer.setData("text/plain", issue.id);
              event.dataTransfer.effectAllowed = "move";
              setDragging(issue.id);
            }}
            onDragEnd={() => {
              setDragging(null);
              setOver(null);
            }}
          >
            {canEdit ? <span className="drag-handle" aria-hidden="true" /> : null}
            <TypeIcon type={issue.type} size={14} />
            <Link href={`/w/${slug}/issues/${issue.key}`} className="mono" draggable={false}>
              {issue.key}
            </Link>
            <span className="checklist-text">{issue.summary}</span>
            <PriorityIcon priority={issue.priority} size={14} />
            <span className="points">{issue.points ?? "–"}</span>
            <Avatar name={issue.assigneeName} size={20} label="" />
          </li>
        ))}
      </ul>
    );
  }

  const points = (issues: PlanIssue[]) => issues.reduce((sum, issue) => sum + (issue.points ?? 0), 0);
  const futures = sprints.filter((sprint) => sprint.state === "future");

  return (
    <div className="planner">
      <div className="planner-sprints">
        {sprints.map((sprint) => (
          <section key={sprint.id} className="plan-card" data-state={sprint.state} aria-label={sprint.name} {...dropTarget(sprint.id, sprint.id)}>
            {editing === sprint.id ? (
              <SprintForm
                initial={sprint}
                submitLabel="Save"
                onCancel={() => setEditing(null)}
                onSubmit={async (value) => {
                  const ok = await run(() => updateSprint(slug, sprint.id, value), "Sprint saved.");
                  if (ok) setEditing(null);
                }}
              />
            ) : (
              <header className="plan-head">
                <div>
                  <h2>
                    {sprint.name}
                    <span className="plan-state" data-state={sprint.state}>{sprint.state === "active" ? "Active" : "Planned"}</span>
                  </h2>
                  <p className="muted">
                    {formatDay(sprint.startsOn)} – {formatDay(sprint.endsOn)}, {sprint.issues.length} issues, {points(sprint.issues)} points
                    {sprint.goal ? `. ${sprint.goal}` : ""}
                  </p>
                </div>
                {canManage ? (
                  <div className="plan-actions">
                    {sprint.state === "future" ? (
                      <button type="button" className="button button-sm" onClick={() => run(() => startSprint(slug, sprint.id), `${sprint.name} started.`)}>
                        <Icon name="zap" size={13} /> Start
                      </button>
                    ) : (
                      <button type="button" className="button button-sm" onClick={() => setCompleting(sprint.id)}>
                        <Icon name="check" size={13} strokeWidth={2.4} /> Complete
                      </button>
                    )}
                    <button type="button" className="button button-sm button-ghost" onClick={() => setEditing(sprint.id)}>Edit</button>
                    {sprint.state === "future" ? (
                      confirmDelete === sprint.id ? (
                        <span className="confirm">
                          Delete? Its issues go to the backlog.
                          <button type="button" className="button button-sm button-danger" onClick={() => run(() => deleteSprint(slug, sprint.id), "Sprint deleted.")}>Delete</button>
                          <button type="button" className="button button-sm button-ghost" onClick={() => setConfirmDelete(null)}>Keep</button>
                        </span>
                      ) : (
                        <button type="button" className="button button-sm button-ghost danger-text" onClick={() => setConfirmDelete(sprint.id)}>Delete</button>
                      )
                    ) : null}
                  </div>
                ) : null}
              </header>
            )}
            {completing === sprint.id ? (
              <div className="complete-panel" role="dialog" aria-label={`Complete ${sprint.name}`}>
                <p>
                  <strong>{sprint.issues.filter((issue) => issue.done).length}</strong> done,{" "}
                  <strong>{sprint.issues.filter((issue) => !issue.done).length}</strong> unfinished. Where should the unfinished issues go?
                </p>
                <Select
                  label="Destination for unfinished issues"
                  value={destination}
                  onChange={setDestination}
                  options={[
                    { value: "backlog", label: "The backlog", icon: <Icon name="backlog" /> },
                    ...futures.map((future) => ({ value: future.id, label: future.name, icon: <Icon name="target" /> })),
                    { value: "new", label: "A new sprint", icon: <Icon name="plus" /> },
                  ]}
                />
                <div className="form-actions">
                  <button
                    type="button"
                    className="button button-sm"
                    onClick={async () => {
                      const ok = await run(() => completeSprint(slug, sprint.id, destination), `${sprint.name} completed.`);
                      if (ok) setCompleting(null);
                    }}
                  >
                    Complete sprint
                  </button>
                  <button type="button" className="button button-sm button-ghost" onClick={() => setCompleting(null)}>Not yet</button>
                </div>
              </div>
            ) : null}
            {issueList(sprint.issues)}
          </section>
        ))}
        {canManage ? (
          creating ? (
            <section className="plan-card">
              <SprintForm
                initial={defaults}
                submitLabel="Create sprint"
                onCancel={() => setCreating(false)}
                onSubmit={async (value) => {
                  const ok = await run(() => createSprint(slug, value), "Sprint created.");
                  if (ok) setCreating(false);
                }}
              />
            </section>
          ) : (
            <button type="button" className="plan-new" onClick={() => setCreating(true)}>
              <Icon name="plus" size={16} /> Plan a sprint
            </button>
          )
        ) : null}
      </div>
      <section className="plan-card plan-backlog" aria-label="Backlog" {...dropTarget("backlog", null)}>
        <header className="plan-head">
          <div>
            <h2>Backlog</h2>
            <p className="muted">
              {backlog.length} issues, {points(backlog)} points. Drag them into a sprint.
            </p>
          </div>
        </header>
        {issueList(backlog.length > backlogLimit ? backlog.slice(0, backlogLimit) : backlog)}
        {backlog.length > backlogLimit ? (
          <div className="load-more">
            <button type="button" className="button button-sm button-ghost" onClick={() => setBacklogLimit((value) => value + 300)}>
              Show more ({backlog.length - backlogLimit} left)
            </button>
          </div>
        ) : null}
      </section>
    </div>
  );
}

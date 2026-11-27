"use client";

import Link from "next/link";
import { useState } from "react";
import { deleteGoal, linkGoal, saveGoal } from "@/app/w/[workspace]/goals/actions";
import { Icon, TypeIcon } from "./icons";
import { Select } from "./select";
import { useAction } from "./use-action";

export type GoalCard = {
  id: string;
  title: string;
  quarter: string;
  description: string;
  percent: number;
  done: number;
  total: number;
  epics: { id: string; key: string; summary: string; done: number; total: number }[];
};

const quarterLabel = (quarter: string) => quarter.replace("-", " ");

/** Goals by quarter (C28): what the work is for, with progress from linked epics. */
export function Goals({ slug, goals, freeEpics, quarters, current, editable }: { slug: string; goals: GoalCard[]; freeEpics: { id: string; key: string; summary: string }[]; quarters: string[]; current: string; editable: boolean }) {
  const { run } = useAction();
  const [draft, setDraft] = useState({ title: "", quarter: current });
  const byQuarter = [...new Set(goals.map((goal) => goal.quarter))].sort().reverse();
  return (
    <div className="goals">
      {editable ? (
        <form
          className="inline-add goal-add"
          onSubmit={async (event) => {
            event.preventDefault();
            const ok = await run(() => saveGoal(slug, draft), "Goal added.");
            if (ok) setDraft({ ...draft, title: "" });
          }}
        >
          <input value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} placeholder="e.g. Make checkout twice as fast" aria-label="New goal" className="grow" />
          <Select className="mini-select" label="Quarter" value={draft.quarter} onChange={(quarter) => setDraft({ ...draft, quarter })} options={quarters.map((quarter) => ({ value: quarter, label: quarterLabel(quarter) }))} />
          <button type="submit" className="button button-sm" disabled={!draft.title.trim()}>
            Add goal
          </button>
        </form>
      ) : null}
      {goals.length === 0 ? (
        <div className="empty-state">
          <Icon name="target" size={22} />
          <strong>No goals yet.</strong>
          <p>Add what this quarter is for, then link the epics that get you there. Progress fills in as their issues get done.</p>
        </div>
      ) : null}
      {byQuarter.map((quarter) => (
        <section key={quarter} aria-labelledby={`q-${quarter}`} className="goal-quarter">
          <h2 id={`q-${quarter}`} className="section-title">
            {quarterLabel(quarter)}
            {quarter === current ? <span className="muted"> · this quarter</span> : null}
          </h2>
          <ul className="goal-list">
            {goals
              .filter((goal) => goal.quarter === quarter)
              .map((goal) => (
                <li key={goal.id} className="goal-card">
                  <div className="goal-head">
                    <strong>{goal.title}</strong>
                    <span className="goal-percent">{goal.percent}%</span>
                    {editable ? (
                      <button type="button" className="icon-button small" aria-label={`Remove the goal ${goal.title}`} onClick={() => run(() => deleteGoal(slug, goal.id), "Goal removed.")}>
                        <Icon name="plus" size={14} style={{ transform: "rotate(45deg)" }} />
                      </button>
                    ) : null}
                  </div>
                  <span className="progress" role="img" aria-label={`${goal.percent}% done: ${goal.done} of ${goal.total} issues`}>
                    <span style={{ width: `${goal.percent}%` }} />
                  </span>
                  <ul className="goal-epics">
                    {goal.epics.map((epic) => (
                      <li key={epic.id}>
                        <TypeIcon type="epic" size={14} />
                        <Link href={`/w/${slug}/issues/${epic.key}`} className="mono">
                          {epic.key}
                        </Link>
                        <span className="checklist-text">{epic.summary}</span>
                        <span className="muted">
                          {epic.done}/{epic.total}
                        </span>
                        {editable ? (
                          <button type="button" className="icon-button small" aria-label={`Unlink ${epic.key}`} onClick={() => run(() => linkGoal(slug, [epic.id], null), `${epic.key} unlinked.`)}>
                            <Icon name="plus" size={13} style={{ transform: "rotate(45deg)" }} />
                          </button>
                        ) : null}
                      </li>
                    ))}
                    {goal.epics.length === 0 ? <li className="muted">No epics linked yet.</li> : null}
                  </ul>
                  {editable && freeEpics.length ? (
                    <Select
                      className="mini-select"
                      label={`Link an epic to ${goal.title}`}
                      value=""
                      onChange={(id) => id && run(() => linkGoal(slug, [id], goal.id), "Epic linked.")}
                      options={[{ value: "", label: "Link an epic…" }, ...freeEpics.map((epic) => ({ value: epic.id, label: `${epic.key} ${epic.summary}` }))]}
                    />
                  ) : null}
                </li>
              ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

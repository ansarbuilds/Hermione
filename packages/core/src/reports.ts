import type { Issue, StatusCategory, Workspace } from "@hermione/domain";
import { localDay } from "./recurring";

/**
 * Team reports (C40), worked out from each issue's history: how long work
 * takes (cycle and lead time), how much is in each state day by day
 * (cumulative flow), and how many issues were opened and finished each week.
 */

const DAY = 86_400_000;
/** Calendar arithmetic on "YYYY-MM-DD" days, done in UTC so it never skips or repeats a day. */
const day = (at: string | number) => new Date(at).toISOString().slice(0, 10);
/** The day a moment fell on where the person is, like `localDay()` for "today". */
const onDay = (at: string) => localDay(new Date(at));
const addDays = (on: string, n: number) => day(Date.parse(`${on}T00:00:00Z`) + n * DAY);

type Step = { at: string; category: StatusCategory };

/** When an issue entered each kind of status, oldest first. */
export function statusTimeline(workspace: Workspace, issue: Issue): Step[] {
  const byName = new Map(workspace.workflow.statuses.map((status) => [status.name.toLowerCase(), status.category]));
  const current = workspace.workflow.statuses.find((status) => status.id === issue.statusId)?.category ?? "todo";
  const moves = (issue.activity ?? []).filter((entry) => entry.field === "statusId").sort((a, b) => a.at.localeCompare(b.at));
  const first = moves.length ? byName.get((moves[0]!.from ?? "").toLowerCase()) ?? "todo" : current;
  const steps: Step[] = [{ at: issue.createdAt, category: first }];
  for (const move of moves) {
    const category = byName.get((move.to ?? "").toLowerCase());
    if (category && category !== steps[steps.length - 1]!.category) steps.push({ at: move.at, category });
  }
  // A status renamed since leaves names we can't place; trust where it is now.
  if (steps[steps.length - 1]!.category !== current) steps.push({ at: issue.updatedAt, category: current });
  return steps;
}

export type FlowTimes = { key: string; summary: string; doneOn: string; leadDays: number; cycleDays: number | null };

/** For issues finished in the window: days from created to done (lead) and from started to done (cycle). */
export function flowTimes(workspace: Workspace, from: string, to: string): FlowTimes[] {
  const out: FlowTimes[] = [];
  for (const issue of workspace.issues) {
    const steps = statusTimeline(workspace, issue);
    const last = steps[steps.length - 1]!;
    if (last.category !== "done") continue;
    // The last time it reached done: reopened work counts from its final finish.
    const doneAt = last.at;
    const doneOn = onDay(doneAt);
    if (doneOn < from || doneOn > to) continue;
    const started = steps.find((step) => step.category === "in_progress");
    const days = (a: string, b: string) => Math.max(0, Math.round(((Date.parse(b) - Date.parse(a)) / DAY) * 10) / 10);
    out.push({ key: issue.key, summary: issue.summary, doneOn, leadDays: days(issue.createdAt, doneAt), cycleDays: started && started.at <= doneAt ? days(started.at, doneAt) : null });
  }
  return out.sort((a, b) => a.doneOn.localeCompare(b.doneOn));
}

export const median = (values: number[]) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : Math.round(((sorted[mid - 1]! + sorted[mid]!) / 2) * 10) / 10;
};

/** How many issues sat in each kind of status at the end of each day. */
export function cumulativeFlow(workspace: Workspace, from: string, to: string): { on: string; todo: number; in_progress: number; done: number }[] {
  const timelines = workspace.issues.filter((issue) => !issue.archived).map((issue) => statusTimeline(workspace, issue).map((step) => ({ ...step, on: onDay(step.at) })));
  const out: { on: string; todo: number; in_progress: number; done: number }[] = [];
  for (let on = from; on <= to; on = addDays(on, 1)) {
    const counts = { on, todo: 0, in_progress: 0, done: 0 };
    for (const steps of timelines) {
      if (steps[0]!.on > on) continue;
      let category = steps[0]!.category;
      for (const step of steps) if (step.on <= on) category = step.category;
      counts[category] += 1;
    }
    out.push(counts);
  }
  return out;
}

/** Monday of the week a day falls in. */
const weekOf = (on: string) => {
  const t = Date.parse(`${on}T00:00:00Z`);
  return day(t - ((new Date(t).getUTCDay() + 6) % 7) * DAY);
};

/** Issues opened and finished each week, Monday to Sunday. */
export function createdVsResolved(workspace: Workspace, from: string, to: string): { week: string; created: number; resolved: number }[] {
  const weeks = new Map<string, { week: string; created: number; resolved: number }>();
  for (let week = weekOf(from); week <= to; week = addDays(week, 7)) weeks.set(week, { week, created: 0, resolved: 0 });
  for (const issue of workspace.issues) {
    const created = onDay(issue.createdAt);
    if (created >= from && created <= to) weeks.get(weekOf(created))!.created += 1;
  }
  for (const item of flowTimes(workspace, from, to)) weeks.get(weekOf(item.doneOn))!.resolved += 1;
  return [...weeks.values()];
}

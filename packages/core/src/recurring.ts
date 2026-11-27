import type { Recurring, Workspace } from "@hermione/domain";
import { CoreError, type Ctx } from "./context";
import { createIssue } from "./issues";

/**
 * Recurring issues (C6). A rule has the day its next issue is due; when a
 * device opens the project on or after that day, `runRecurring` makes the
 * issue and moves the day on. Each made issue remembers its rule and day, so
 * a day is made once even if two devices both run it before syncing (the
 * second sees the first's issue once they've synced, and skips that day).
 */

const DAY = 86_400_000;

/** Today on this device's calendar (not UTC), as YYYY-MM-DD. */
export function localDay(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}
const iso = (time: number) => new Date(time).toISOString().slice(0, 10);

export function nextAfter(rule: Pick<Recurring, "every">, day: string): string {
  const at = Date.parse(`${day}T00:00:00Z`);
  switch (rule.every) {
    case "day":
      return iso(at + DAY);
    case "weekday": {
      let next = at + DAY;
      while ([0, 6].includes(new Date(next).getUTCDay())) next += DAY;
      return iso(next);
    }
    case "week":
      return iso(at + 7 * DAY);
    case "2weeks":
      return iso(at + 14 * DAY);
    case "month": {
      const date = new Date(at);
      const month = date.getUTCMonth() + 1;
      const last = new Date(Date.UTC(date.getUTCFullYear(), month + 1, 0)).getUTCDate();
      return iso(Date.UTC(date.getUTCFullYear(), month, Math.min(date.getUTCDate(), last)));
    }
  }
}

export const everyLabel: Record<Recurring["every"], string> = { day: "Every day", weekday: "Every weekday", week: "Every week", "2weeks": "Every two weeks", month: "Every month" };

export type RecurringInput = Omit<Recurring, "id"> & { id?: string };

export function saveRecurring(workspace: Workspace, input: RecurringInput, ctx: Ctx): Recurring {
  const summary = input.summary.trim();
  if (!summary) throw new CoreError("Give the recurring issue a summary.", "invalid");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.next)) throw new CoreError("Pick the first day.", "invalid");
  if (!everyLabel[input.every]) throw new CoreError("Pick how often.", "invalid");
  if (input.assigneeId && !workspace.users.some((user) => user.id === input.assigneeId)) throw new CoreError("That person isn't in this project.", "invalid");
  const rules = workspace.recurring ?? [];
  const rule: Recurring = { ...input, id: input.id ?? ctx.id(), summary, labels: input.labels.map((label) => label.trim()).filter(Boolean) };
  workspace.recurring = rules.some((item) => item.id === rule.id) ? rules.map((item) => (item.id === rule.id ? rule : item)) : [...rules, rule];
  return rule;
}

export function deleteRecurring(workspace: Workspace, id: string) {
  workspace.recurring = (workspace.recurring ?? []).filter((rule) => rule.id !== id);
}

/** Make the issues that are due by `today`: one per rule, for its latest due day. Returns their keys. */
export function runRecurring(workspace: Workspace, today: string, ctx: Ctx): string[] {
  const made: string[] = [];
  workspace.recurring = (workspace.recurring ?? []).map((rule) => {
    if (rule.paused || rule.next > today) return rule;
    // After a long break, make one issue for the latest missed day, not one per day.
    let due = rule.next;
    for (let next = nextAfter(rule, due); next <= today; next = nextAfter(rule, next)) due = next;
    const exists = workspace.issues.some((issue) => issue.recurring?.id === rule.id && issue.recurring.on === due);
    if (!exists) {
      const issue = createIssue(
        workspace,
        { fields: { summary: rule.summary, type: rule.type, priority: rule.priority, assigneeId: rule.assigneeId, labels: rule.labels, dueOn: due }, placement: "top", via: everyLabel[rule.every].toLowerCase() },
        ctx,
      );
      issue.recurring = { id: rule.id, on: due };
      made.push(issue.key);
    }
    return { ...rule, next: nextAfter(rule, due) };
  });
  return made;
}

import { issueChanges, type Activity, type Issue, type RequirableField, type Workspace } from "@hermione/domain";
import { invalid, type Ctx } from "./context";
import { formatDay, formatMinutes, priorityLabel, typeLabel } from "./format";

/** Readable names for ids and codes, as stored in an issue's activity. */
export function fieldNamer(workspace: Workspace) {
  return (field: string, value: unknown): string | null => {
    if (value === null || value === undefined || value === "") return null;
    switch (field) {
      case "statusId":
        return workspace.workflow.statuses.find((status) => status.id === value)?.name ?? "Unknown";
      case "assigneeId":
        return workspace.users.find((user) => user.id === value)?.name ?? "Unknown";
      case "sprintId":
        return (workspace.sprints ?? []).find((sprint) => sprint.id === value)?.name ?? "Unknown sprint";
      case "parentId":
        return workspace.issues.find((issue) => issue.id === value)?.key ?? "Unknown";
      case "releaseId":
        return (workspace.releases ?? []).find((release) => release.id === value)?.name ?? "Unknown";
      case "priority":
        return priorityLabel[value as keyof typeof priorityLabel] ?? String(value);
      case "type":
        return typeLabel[value as keyof typeof typeLabel] ?? String(value);
      case "dueOn":
        return formatDay(String(value));
      case "estimateMinutes":
        return formatMinutes(Number(value));
      default:
        return Array.isArray(value) ? (value.length ? value.join(", ") : null) : String(value);
    }
  };
}

export const requirableLabel: Record<RequirableField, string> = { assigneeId: "an assignee", storyPoints: "story points", dueOn: "a due date", description: "a description", estimateMinutes: "an estimate" };

/** The workflow's rules for moving into a status (C26). Throws a readable error. */
export function checkTransition(workspace: Workspace, before: Issue, after: Issue) {
  if (before.statusId === after.statusId) return;
  const to = workspace.workflow.statuses.find((status) => status.id === after.statusId);
  if (!to) return;
  const name = (id: string) => workspace.workflow.statuses.find((status) => status.id === id)?.name ?? "that status";
  if (to.from?.length && !to.from.includes(before.statusId)) {
    invalid(`${before.key} can't move from ${name(before.statusId)} to ${to.name}: ${to.name} only takes issues from ${to.from.map(name).join(" or ")}.`);
  }
  const missing = (to.requires ?? []).filter((field) => {
    const value = after[field];
    return value === null || value === undefined || (typeof value === "string" && !value.trim());
  });
  if (missing.length) {
    const list = missing.map((field) => requirableLabel[field]);
    invalid(`${before.key} needs ${list.length > 1 ? `${list.slice(0, -1).join(", ")} and ${list.at(-1)}` : list[0]} before it can move to ${to.name}.`);
  }
}

/** `after` in place of `before`, with activity for what changed. Status moves follow the workflow's rules. */
export function withChanges(workspace: Workspace, before: Issue, after: Issue, ctx: Ctx, via?: string): Issue {
  checkTransition(workspace, before, after);
  const entries = issueChanges(before, after, ctx.actorId, ctx.now, fieldNamer(workspace), ctx.id).map((entry) => (via ? { ...entry, via } : entry));
  return { ...after, updatedAt: ctx.now, activity: [...(before.activity ?? []), ...entries] };
}

export function event(ctx: Ctx, field: string, to: string | null = null): Activity {
  return { id: ctx.id(), actorId: ctx.actorId, at: ctx.now, field, to };
}

/**
 * Fields whose latest change came from the assistant, and the request that
 * made it (D7): the issue page marks them with a sparkle. A later change by
 * hand clears the mark.
 */
export function aiSetFields(issue: Issue): Map<string, { at: string; via: string }> {
  const latest = new Map<string, Activity>();
  for (const entry of issue.activity ?? []) {
    const seen = latest.get(entry.field);
    if (!seen || seen.at <= entry.at) latest.set(entry.field, entry);
  }
  const out = new Map<string, { at: string; via: string }>();
  for (const [field, entry] of latest) if (entry.via) out.set(field, { at: entry.at, via: entry.via });
  return out;
}

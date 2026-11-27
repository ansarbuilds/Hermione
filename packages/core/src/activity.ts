import { issueChanges, type Activity, type Issue, type Workspace } from "@hermione/domain";
import type { Ctx } from "./context";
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

/** `after` in place of `before`, with activity for what changed. */
export function withChanges(workspace: Workspace, before: Issue, after: Issue, ctx: Ctx, via?: string): Issue {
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

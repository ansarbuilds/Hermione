import { randomUUID } from "node:crypto";
import { issueChanges, type Activity, type Issue, type Workspace } from "@hermione/domain";
import { formatDay, priorityLabel, typeLabel } from "./format";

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

export function formatMinutes(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return "0m";
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return h ? (m ? `${h}h ${m}m` : `${h}h`) : `${m}m`;
}

/** Apply `after` in place of `before`, appending activity for what changed. */
export function withChanges(workspace: Workspace, before: Issue, after: Issue, actorId: string): Issue {
  const at = new Date().toISOString();
  const entries = issueChanges(before, after, actorId, at, fieldNamer(workspace), randomUUID);
  return { ...after, updatedAt: at, activity: [...(before.activity ?? []), ...entries] };
}

export function event(actorId: string, field: string, to: string | null = null): Activity {
  return { id: randomUUID(), actorId, at: new Date().toISOString(), field, to };
}

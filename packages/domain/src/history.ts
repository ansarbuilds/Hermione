import type { Activity, Issue } from "./types";

type Named = (field: string, value: unknown) => string | null;

const tracked: (keyof Issue)[] = [
  "summary",
  "type",
  "statusId",
  "priority",
  "assigneeId",
  "sprintId",
  "parentId",
  "storyPoints",
  "dueOn",
  "startOn",
  "labels",
  "releaseId",
  "estimateMinutes",
  "description",
];

function text(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (Array.isArray(value)) return value.length ? value.join(", ") : null;
  return String(value);
}

/**
 * The activity entries for an edit: one per changed field, newest last.
 * `name` turns ids into readable names ("Priya Nair", "In review").
 */
export function issueChanges(
  before: Issue,
  after: Issue,
  actorId: string,
  at: string,
  name: Named = (_, value) => text(value),
  newId: () => string = () => Math.random().toString(36).slice(2),
): Activity[] {
  const entries: Activity[] = [];
  for (const field of tracked) {
    const a = before[field];
    const b = after[field];
    if (JSON.stringify(a ?? null) === JSON.stringify(b ?? null)) continue;
    entries.push({
      id: newId(),
      actorId,
      at,
      field,
      // Descriptions are long; the entry only says that they changed.
      from: field === "description" ? null : name(field, a),
      to: field === "description" ? null : name(field, b),
    });
  }
  return entries;
}

export const fieldLabel: Record<string, string> = {
  created: "created the issue",
  summary: "summary",
  type: "type",
  statusId: "status",
  priority: "priority",
  assigneeId: "assignee",
  sprintId: "sprint",
  parentId: "parent",
  storyPoints: "story points",
  dueOn: "due date",
  startOn: "start date",
  labels: "labels",
  releaseId: "release",
  estimateMinutes: "estimate",
  description: "description",
  comment: "commented",
  link: "linked",
  worklog: "logged time",
  attachment: "attached a file",
  archived: "archived the issue",
};

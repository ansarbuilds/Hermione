import type { Issue, Workspace } from "@hermione/domain";

/** Your work today (C3, C14): late, due today, in progress, then the rest assigned to you. */
export function todayFor(workspace: Workspace, meId: string | null, today: string, limit = 8): { issue: Issue; why: "late" | "today" | "doing" | "" }[] {
  if (!meId) return [];
  const category = new Map(workspace.workflow.statuses.map((status) => [status.id, status.category]));
  const rank = { late: 0, today: 1, doing: 2, "": 3 } as const;
  return workspace.issues
    .filter((issue) => issue.assigneeId === meId && !issue.archived && !issue.triage && category.get(issue.statusId) !== "done")
    .map((issue) => {
      const why: "late" | "today" | "doing" | "" = issue.dueOn && issue.dueOn < today ? "late" : issue.dueOn === today ? "today" : category.get(issue.statusId) === "in_progress" ? "doing" : "";
      return { issue, why };
    })
    .sort((a, b) => rank[a.why] - rank[b.why] || (a.issue.dueOn ?? "9999").localeCompare(b.issue.dueOn ?? "9999"))
    .slice(0, limit);
}

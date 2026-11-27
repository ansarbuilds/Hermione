import { upgradeRanks } from "./rank";
import type { Issue, Page, Sprint, Workspace } from "./types";

const labelPalette = ["#6366f1", "#0ea5e9", "#10b981", "#f59e0b", "#ef4444", "#ec4899", "#8b5cf6", "#14b8a6"];

export function labelColor(name: string, workspace?: Pick<Workspace, "labels">): string {
  const known = workspace?.labels?.find((label) => label.name.toLowerCase() === name.toLowerCase());
  if (known) return known.color;
  let h = 0;
  for (const ch of name.toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return labelPalette[h % labelPalette.length]!;
}

function normalizeIssue(issue: Issue): Issue {
  return {
    ...issue,
    links: issue.links ?? [],
    worklogs: issue.worklogs ?? [],
    estimateMinutes: issue.estimateMinutes ?? null,
    attachments: issue.attachments ?? [],
    activity: issue.activity ?? [],
    watcherIds: issue.watcherIds ?? [issue.reporterId, ...(issue.assigneeId && issue.assigneeId !== issue.reporterId ? [issue.assigneeId] : [])],
    releaseId: issue.releaseId ?? null,
    customFields: issue.customFields ?? {},
    archived: issue.archived ?? false,
  };
}

function normalizePage(page: Page): Page {
  return { ...page, icon: page.icon ?? null, cover: page.cover ?? null };
}

/** Fill every optional collection so callers can rely on it, and keep `sprint` = the active sprint. */
export function normalizeWorkspace(workspace: Workspace): Workspace {
  let sprints: Sprint[] = workspace.sprints ?? (workspace.sprint ? [workspace.sprint] : []);
  if (workspace.sprint && !sprints.some((sprint) => sprint.id === workspace.sprint!.id)) {
    sprints = [...sprints, workspace.sprint];
  }
  const active = sprints.find((sprint) => sprint.state === "active") ?? null;
  return {
    ...workspace,
    sprints,
    sprint: active,
    issues: upgradeRanks(workspace.issues).map(normalizeIssue),
    pages: workspace.pages.map(normalizePage),
    releases: workspace.releases ?? [],
    labels: workspace.labels ?? [],
    customFields: workspace.customFields ?? [],
    savedViews: workspace.savedViews ?? [],
    recurring: workspace.recurring ?? [],
    trash: workspace.trash ?? [],
    goals: workspace.goals ?? [],
    pageTemplates: workspace.pageTemplates ?? [],
    automations: workspace.automations ?? [],
    inboxReadAt: workspace.inboxReadAt ?? null,
  };
}

/** Issues that are not archived. Most views use this. */
export function liveIssues(workspace: Workspace): Issue[] {
  return workspace.issues.filter((issue) => !issue.archived);
}

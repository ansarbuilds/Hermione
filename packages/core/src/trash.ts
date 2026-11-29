import type { Issue, IssueLink, Page, TrashItem, Workspace } from "@hermione/domain";
import { CoreError, type Ctx } from "./context";
import { inverseLink } from "./issues";

/**
 * Trash (C24): deleted issues and pages are kept 30 days, then purged.
 * An issue goes with its own links and remembers its children, so restoring
 * puts it back as it was, as far as what's left allows.
 */
export const TRASH_DAYS = 30;
const DAY = 86_400_000;

export function trashIssues(workspace: Workspace, issueIds: string[], ctx: Ctx) {
  const ids = new Set(issueIds);
  const gone = workspace.issues.filter((issue) => ids.has(issue.id));
  const trash = workspace.trash ?? [];
  for (const issue of gone) {
    trash.push({ id: issue.id, kind: "issue", deletedAt: ctx.now, deletedBy: ctx.actorId, issue, childIds: workspace.issues.filter((child) => child.parentId === issue.id && !ids.has(child.id)).map((child) => child.id) });
  }
  workspace.trash = trash;
  workspace.issues = workspace.issues
    .filter((issue) => !ids.has(issue.id))
    .map((issue) => ({
      ...issue,
      parentId: issue.parentId && ids.has(issue.parentId) ? null : issue.parentId,
      links: (issue.links ?? []).filter((link) => !ids.has(link.issueId)),
    }));
}

export function trashPage(workspace: Workspace, pageId: string, ctx: Ctx) {
  const page = workspace.pages.find((item) => item.id === pageId);
  if (!page) return;
  const childIds = workspace.pages.filter((child) => child.parentId === pageId).map((child) => child.id);
  for (const child of workspace.pages) if (child.parentId === pageId) child.parentId = page.parentId;
  workspace.pages = workspace.pages.filter((item) => item.id !== pageId);
  workspace.trash = [...(workspace.trash ?? []), { id: page.id, kind: "page", deletedAt: ctx.now, deletedBy: ctx.actorId, page, childIds }];
}

export function restoreFromTrash(workspace: Workspace, ids: string[]) {
  const wanted = new Set(ids);
  const items = (workspace.trash ?? []).filter((item) => wanted.has(item.id));
  if (!items.length) throw new CoreError("That's no longer in the Trash.", "not_found");
  // Issues first (parents before children), so links and parents find each other.
  const issues = items.filter((item): item is TrashItem & { issue: Issue } => item.kind === "issue" && Boolean(item.issue));
  for (const item of issues) workspace.issues.push({ ...item.issue, links: [] });
  const byId = new Map(workspace.issues.map((issue) => [issue.id, issue]));
  for (const item of issues) {
    const issue = byId.get(item.id)!;
    if (issue.parentId && !byId.has(issue.parentId)) issue.parentId = null;
    if (issue.sprintId && !(workspace.sprints ?? []).some((sprint) => sprint.id === issue.sprintId)) issue.sprintId = null;
    if (issue.releaseId && !(workspace.releases ?? []).some((release) => release.id === issue.releaseId)) issue.releaseId = null;
    if (!workspace.workflow.statuses.some((status) => status.id === issue.statusId)) issue.statusId = [...workspace.workflow.statuses].sort((a, b) => a.position - b.position)[0]!.id;
    const links: IssueLink[] = (item.issue.links ?? []).filter((link) => byId.has(link.issueId));
    issue.links = links;
    for (const link of links) {
      const other = byId.get(link.issueId)!;
      const back = inverseLink[link.type];
      if (!(other.links ?? []).some((entry) => entry.type === back && entry.issueId === issue.id)) other.links = [...(other.links ?? []), { type: back, issueId: issue.id }];
    }
    for (const childId of item.childIds ?? []) {
      const child = byId.get(childId);
      if (child && !child.parentId) child.parentId = issue.id;
    }
  }
  workspace.issues.sort((a, b) => a.number - b.number);
  // Newest first: a page trashed after its children comes back before them, so they find their parent again.
  for (const item of [...items].reverse()) {
    if (item.kind !== "page" || !item.page) continue;
    const page: Page = { ...item.page };
    if (page.parentId && !workspace.pages.some((other) => other.id === page.parentId)) page.parentId = null;
    if (workspace.pages.some((other) => other.slug === page.slug)) page.slug = `${page.slug}-${page.id.slice(0, 4)}`;
    workspace.pages.push(page);
    for (const childId of item.childIds ?? []) {
      const child = workspace.pages.find((other) => other.id === childId);
      if (child && child.parentId === item.page.parentId) child.parentId = page.id;
    }
  }
  workspace.trash = (workspace.trash ?? []).filter((item) => !wanted.has(item.id));
}

/** Delete for good: the given items, or everything older than 30 days. Returns attachment ids to remove from disk. */
export function purgeTrash(workspace: Workspace, ids: string[] | null, now: string): string[] {
  const cutoff = new Date(Date.parse(now) - TRASH_DAYS * DAY).toISOString();
  const wanted = ids ? new Set(ids) : null;
  const going = (workspace.trash ?? []).filter((item) => (wanted ? wanted.has(item.id) : item.deletedAt < cutoff));
  if (!going.length) return [];
  const goingIds = new Set(going.map((item) => item.id));
  workspace.trash = (workspace.trash ?? []).filter((item) => !goingIds.has(item.id));
  return going.flatMap((item) => (item.issue?.attachments ?? []).map((file) => file.id));
}

/** Days left before an item is purged. */
export const daysLeft = (item: TrashItem, now = new Date()) => Math.max(0, TRASH_DAYS - Math.floor((now.getTime() - Date.parse(item.deletedAt)) / DAY));

export type ClearPart = "issues" | "pages" | "sprints" | "releases";
export const clearParts: ClearPart[] = ["issues", "pages", "sprints", "releases"];
export type Cleared = { issues: number; pages: number; sprints: number; releases: number; keptPrivate: number };

/**
 * Start a project fresh. Issues and pages go to the Trash (kept 30 days, and
 * restorable); sprints and releases are removed. Someone else's private page
 * is never touched. The library saves this as one change, so one Undo brings
 * everything back.
 */
export function clearProject(workspace: Workspace, parts: ClearPart[], ctx: Ctx): Cleared {
  const want = new Set(parts.length ? parts : clearParts);
  const cleared: Cleared = { issues: 0, pages: 0, sprints: 0, releases: 0, keptPrivate: 0 };
  if (want.has("issues")) {
    cleared.issues = workspace.issues.length;
    trashIssues(workspace, workspace.issues.map((issue) => issue.id), ctx);
  }
  if (want.has("pages")) {
    const mine = (page: Page) => !page.private || page.authorId === ctx.actorId;
    cleared.keptPrivate = workspace.pages.filter((page) => !mine(page)).length;
    // Children first, so each page is trashed with the place it sat in.
    const depth = (page: Page): number => {
      let n = 0;
      for (let parent = page.parentId; parent && n < 50; n++) parent = workspace.pages.find((item) => item.id === parent)?.parentId ?? null;
      return n;
    };
    const doomed = workspace.pages.filter(mine).sort((a, b) => depth(b) - depth(a));
    for (const page of doomed) trashPage(workspace, page.id, ctx);
    cleared.pages = doomed.length;
  }
  if (want.has("sprints")) {
    cleared.sprints = (workspace.sprints ?? []).length;
    workspace.sprints = [];
    workspace.sprint = null;
    for (const issue of workspace.issues) issue.sprintId = null;
  }
  if (want.has("releases")) {
    cleared.releases = (workspace.releases ?? []).length;
    workspace.releases = [];
    for (const issue of workspace.issues) issue.releaseId = null;
  }
  return cleared;
}

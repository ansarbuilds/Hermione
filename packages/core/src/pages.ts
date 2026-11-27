import type { Page, Workspace } from "@hermione/domain";
import { CoreError, type Ctx, invalid } from "./context";

export type PageInput = { title: string; body: string; parentId: string | null; icon?: string | null };

/** What a page was before an edit, for its version history. */
export type PageVersionSource = { title: string; body: string; authorId: string; savedAt: string };

export function findPage(workspace: Workspace, pageId: string): Page {
  const page = workspace.pages.find((item) => item.id === pageId);
  if (!page) throw new CoreError("That page no longer exists.", "not_found");
  return page;
}

export function slugify(title: string): string {
  return (
    title
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "page"
  );
}

function uniqueSlug(base: string, pages: Page[]): string {
  const taken = new Set(pages.map((page) => page.slug));
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}-${n}`)) n += 1;
  return `${base}-${n}`;
}

/** The page itself and everything under it, so a page can't be moved inside itself. */
export function selfAndDescendants(pages: Page[], pageId: string): Set<string> {
  const ids = new Set([pageId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const page of pages) {
      if (page.parentId && ids.has(page.parentId) && !ids.has(page.id)) {
        ids.add(page.id);
        grew = true;
      }
    }
  }
  return ids;
}

function checked(workspace: Workspace, input: PageInput, pageId: string | null) {
  const title = input.title.trim();
  if (!title) invalid("Add a title.");
  if (title.length > 200) invalid("Keep the title under 200 characters.");
  const parentId = input.parentId || null;
  if (parentId) {
    if (!workspace.pages.some((page) => page.id === parentId)) invalid("Pick a parent page.");
    if (pageId && selfAndDescendants(workspace.pages, pageId).has(parentId)) invalid("A page can't sit inside itself or one of its own subpages.");
  }
  return { title, parentId, body: input.body };
}

const icon = (value: string | null | undefined) => (value ? [...value.trim()].slice(0, 2).join("") || null : null);

export function createPage(workspace: Workspace, input: PageInput, ctx: Ctx): Page {
  const fields = checked(workspace, input, null);
  const siblings = workspace.pages.filter((page) => page.parentId === fields.parentId);
  const page: Page = {
    ...fields,
    id: ctx.id(),
    slug: uniqueSlug(slugify(fields.title), workspace.pages),
    status: "current",
    position: Math.max(-1, ...siblings.map((item) => item.position)) + 1,
    authorId: ctx.actorId,
    updatedAt: ctx.now,
    comments: [],
    icon: icon(input.icon),
    cover: null,
  };
  workspace.pages.push(page);
  return page;
}

/** Edit a page. The slug stays, so links keep working. Returns the old content when it changed. */
export function updatePage(workspace: Workspace, pageId: string, input: PageInput, ctx: Ctx): PageVersionSource | null {
  const page = findPage(workspace, pageId);
  const fields = checked(workspace, input, pageId);
  const contentChanged = fields.title !== page.title || fields.body !== page.body;
  if (!contentChanged && fields.parentId === page.parentId) return null;
  const previous: PageVersionSource = { title: page.title, body: page.body, authorId: page.authorId, savedAt: page.updatedAt };
  Object.assign(page, fields, { authorId: ctx.actorId, updatedAt: ctx.now });
  return contentChanged ? previous : null;
}

/** Make older content current. The page as it is now goes into history. */
export function restorePage(workspace: Workspace, pageId: string, older: { title: string; body: string }, ctx: Ctx): PageVersionSource {
  const page = findPage(workspace, pageId);
  const previous: PageVersionSource = { title: page.title, body: page.body, authorId: page.authorId, savedAt: page.updatedAt };
  Object.assign(page, { title: older.title, body: older.body, authorId: ctx.actorId, updatedAt: ctx.now });
  return previous;
}

/** Put a page under `parentId` (null for the top level), before `beforeId` among its new siblings. */
export function movePage(workspace: Workspace, pageId: string, parentId: string | null, beforeId: string | null) {
  const page = findPage(workspace, pageId);
  if (parentId && selfAndDescendants(workspace.pages, pageId).has(parentId)) invalid("A page can't go inside itself or one of its subpages.");
  const siblings = workspace.pages.filter((item) => item.parentId === parentId && item.id !== pageId).sort((a, b) => a.position - b.position);
  const at = beforeId ? siblings.findIndex((item) => item.id === beforeId) : -1;
  siblings.splice(at < 0 ? siblings.length : at, 0, page);
  page.parentId = parentId;
  siblings.forEach((item, index) => {
    item.position = index;
  });
}

export function setPageLook(workspace: Workspace, pageId: string, look: { icon?: string | null; cover?: string | null }) {
  const page = findPage(workspace, pageId);
  if (look.icon !== undefined) page.icon = icon(look.icon);
  if (look.cover !== undefined) page.cover = look.cover && /^[a-z-]{1,24}$/.test(look.cover) ? look.cover : null;
}

export function setPageArchived(workspace: Workspace, pageId: string, archived: boolean) {
  findPage(workspace, pageId).status = archived ? "archived" : "current";
}

/** Delete a page for good. Its subpages move up to its parent. */
export function deletePage(workspace: Workspace, pageId: string) {
  const page = workspace.pages.find((item) => item.id === pageId);
  if (!page) return;
  for (const child of workspace.pages) if (child.parentId === pageId) child.parentId = page.parentId;
  workspace.pages = workspace.pages.filter((item) => item.id !== pageId);
}

/** Labels and privacy for a page (C35). Only the author can make a page private or share it again. */
export function setPageMeta(workspace: Workspace, pageId: string, input: { labels?: string[]; private?: boolean }, ctx: Ctx) {
  const page = findPage(workspace, pageId);
  if (input.labels) {
    const seen = new Set<string>();
    const labels: string[] = [];
    for (const raw of input.labels) {
      const label = raw.trim().replace(/^#/, "").slice(0, 32);
      if (!label || seen.has(label.toLowerCase())) continue;
      seen.add(label.toLowerCase());
      labels.push(label);
    }
    if (labels.length > 10) invalid("A page can have up to 10 labels.");
    if (labels.length) page.labels = labels;
    else delete page.labels;
  }
  if (input.private !== undefined) {
    if (page.authorId !== ctx.actorId) throw new CoreError("Only the person who wrote this page can change who sees it.", "not_allowed");
    if (input.private) page.private = true;
    else delete page.private;
  }
}

/** Someone else's private page can't be read or changed (C35). */
export function guardPrivate(workspace: Workspace, change: { type: string } & Record<string, unknown>, ctx: Ctx) {
  const pageId = typeof change.pageId === "string" ? change.pageId : change.type === "comment.add" && change.target === "page" && typeof change.id === "string" ? change.id : null;
  if (!pageId) return;
  const page = workspace.pages.find((item) => item.id === pageId);
  if (page?.private && page.authorId !== ctx.actorId) throw new CoreError("That page is private.", "not_allowed");
}

/** The workspace as one person sees it: other people's private pages left out, their subpages moved to the top. */
export function forViewer(workspace: Workspace, viewerId: string | null): Workspace {
  const hidden = new Set(workspace.pages.filter((page) => page.private && page.authorId !== viewerId).map((page) => page.id));
  if (!hidden.size) return workspace;
  // Their subpages stay visible, at the top level, so nothing of yours goes missing.
  return {
    ...workspace,
    pages: workspace.pages.filter((page) => !hidden.has(page.id)).map((page) => (page.parentId && hidden.has(page.parentId) ? { ...page, parentId: null } : page)),
  };
}

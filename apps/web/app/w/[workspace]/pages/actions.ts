"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { can, type Page, type Workspace } from "@hermione/domain";
import { attempt } from "@/lib/attempt";
import { mutateWorkspace, readPageVersions, savePage } from "@/lib/local-store";
import { currentMember, getWorkspace } from "@/lib/workspace";

export type PageFormState = { error: string | null; values?: Record<string, string>; attempt?: number };

function failed(state: PageFormState, form: FormData, error: string): PageFormState {
  const values: Record<string, string> = {};
  for (const [name, value] of form.entries()) if (typeof value === "string") values[name] = value;
  return { error, values, attempt: (state.attempt ?? 0) + 1 };
}

function text(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value.trim() : "";
}

function slugify(title: string): string {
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

// The page itself and everything under it, so a page can't be moved inside itself.
function selfAndDescendants(pages: Page[], pageId: string): Set<string> {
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

function parseFields(form: FormData, workspace: Workspace, pageId: string | null) {
  const title = text(form, "title");
  if (!title) return "Add a title.";
  if (title.length > 200) return "Keep the title under 200 characters.";
  const parentId = text(form, "parentId") || null;
  if (parentId) {
    if (!workspace.pages.some((page) => page.id === parentId)) return "Pick a parent page.";
    if (pageId && selfAndDescendants(workspace.pages, pageId).has(parentId)) {
      return "A page can't sit inside itself or one of its own subpages.";
    }
  }
  const body = typeof form.get("body") === "string" ? (form.get("body") as string) : "";
  return { title, parentId, body };
}

async function loadEditable(slug: string, action: "page.create" | "page.edit") {
  const result = await getWorkspace(slug);
  if (!result) return "Workspace not found.";
  const member = currentMember(result.workspace);
  if (!member || !can(member.membership, action)) return "You don't have permission to do that.";
  return { workspace: result.workspace, member };
}

export async function createPage(slug: string, state: PageFormState, form: FormData): Promise<PageFormState> {
  const loaded = await loadEditable(slug, "page.create");
  if (typeof loaded === "string") return failed(state, form, loaded);
  const { workspace, member } = loaded;
  const fields = parseFields(form, workspace, null);
  if (typeof fields === "string") return failed(state, form, fields);

  const siblings = workspace.pages.filter((page) => page.parentId === fields.parentId);
  const page: Page = {
    ...fields,
    id: randomUUID(),
    slug: uniqueSlug(slugify(fields.title), workspace.pages),
    status: "current",
    position: Math.max(-1, ...siblings.map((item) => item.position)) + 1,
    authorId: member.user.id,
    updatedAt: new Date().toISOString(),
    comments: [],
    icon: text(form, "icon") ? [...text(form, "icon")].slice(0, 2).join("") : null,
  };

  await savePage(slug, page, null);
  revalidatePath(`/w/${slug}`, "layout");
  redirect(`/w/${slug}/pages/${page.slug}`);
}

export async function updatePage(
  slug: string,
  pageId: string,
  state: PageFormState,
  form: FormData,
): Promise<PageFormState> {
  const loaded = await loadEditable(slug, "page.edit");
  if (typeof loaded === "string") return failed(state, form, loaded);
  const { workspace, member } = loaded;
  const existing = workspace.pages.find((page) => page.id === pageId);
  if (!existing) return failed(state, form, "That page no longer exists.");
  const fields = parseFields(form, workspace, pageId);
  if (typeof fields === "string") return failed(state, form, fields);

  const unchanged =
    fields.title === existing.title && fields.body === existing.body && fields.parentId === existing.parentId;
  if (!unchanged) {
    const contentChanged = fields.title !== existing.title || fields.body !== existing.body;
    // The slug stays the same on edit so links to the page keep working.
    const page: Page = { ...existing, ...fields, authorId: member.user.id, updatedAt: new Date().toISOString() };
    await savePage(slug, page, contentChanged ? existing : null);
    revalidatePath(`/w/${slug}`, "layout");
  }
  redirect(`/w/${slug}/pages/${existing.slug}`);
}

// ------------------------------------------------------------ page tools


async function pageEditor(slug: string) {
  const loaded = await loadEditable(slug, "page.edit");
  if (typeof loaded === "string") throw new Error(loaded);
  return loaded;
}

/** Make an older version current. The page as it is now goes into history first. */
export async function restorePageVersion(slug: string, pageId: string, version: number) {
  return attempt(async () => {
    const { workspace, member } = await pageEditor(slug);
    const page = workspace.pages.find((item) => item.id === pageId);
    if (!page) throw new Error("That page no longer exists.");
    const versions = await readPageVersions(slug, pageId);
    const older = versions[version - 1];
    if (!older) throw new Error("That version no longer exists.");
    await savePage(slug, { ...page, title: older.title, body: older.body, authorId: member.user.id, updatedAt: new Date().toISOString() }, page);
    revalidatePath(`/w/${slug}`, "layout");
    return page.slug;
  });
}

/** Put a page under `parentId` (null for the top level), before `beforeId` among its new siblings. */
export async function movePage(slug: string, pageId: string, parentId: string | null, beforeId: string | null) {
  return attempt(async () => {
    await pageEditor(slug);
    await mutateWorkspace(slug, (workspace) => {
      const page = workspace.pages.find((item) => item.id === pageId);
      if (!page) throw new Error("That page no longer exists.");
      if (parentId && selfAndDescendants(workspace.pages, pageId).has(parentId)) {
        throw new Error("A page can't go inside itself or one of its subpages.");
      }
      const siblings = workspace.pages
        .filter((item) => item.parentId === parentId && item.id !== pageId)
        .sort((a, b) => a.position - b.position);
      const at = beforeId ? siblings.findIndex((item) => item.id === beforeId) : -1;
      siblings.splice(at < 0 ? siblings.length : at, 0, page);
      page.parentId = parentId;
      siblings.forEach((item, index) => {
        item.position = index;
      });
    });
    revalidatePath(`/w/${slug}`, "layout");
  });
}

export async function setPageLook(slug: string, pageId: string, look: { icon?: string | null; cover?: string | null }) {
  return attempt(async () => {
    await pageEditor(slug);
    await mutateWorkspace(slug, (workspace) => {
      const page = workspace.pages.find((item) => item.id === pageId);
      if (!page) throw new Error("That page no longer exists.");
      if (look.icon !== undefined) page.icon = look.icon ? [...look.icon].slice(0, 2).join("") : null;
      if (look.cover !== undefined) page.cover = look.cover && /^[a-z-]{1,24}$/.test(look.cover) ? look.cover : null;
    });
    revalidatePath(`/w/${slug}`, "layout");
  });
}

export async function setPageArchived(slug: string, pageId: string, archived: boolean) {
  return attempt(async () => {
    await pageEditor(slug);
    await mutateWorkspace(slug, (workspace) => {
      const page = workspace.pages.find((item) => item.id === pageId);
      if (!page) throw new Error("That page no longer exists.");
      page.status = archived ? "archived" : "current";
    });
    revalidatePath(`/w/${slug}`, "layout");
  });
}

/** Delete a page for good. Its subpages move up to its parent. */
export async function deletePage(slug: string, pageId: string) {
  const outcome = await attempt(async () => {
    await pageEditor(slug);
    await mutateWorkspace(slug, (workspace) => {
      const page = workspace.pages.find((item) => item.id === pageId);
      if (!page) return;
      for (const child of workspace.pages) if (child.parentId === pageId) child.parentId = page.parentId;
      workspace.pages = workspace.pages.filter((item) => item.id !== pageId);
    });
  });
  if (!outcome.ok) return outcome;
  revalidatePath(`/w/${slug}`, "layout");
  redirect(`/w/${slug}/pages`);
}

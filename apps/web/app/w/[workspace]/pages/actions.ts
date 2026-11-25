"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { can, type Page, type Workspace } from "@hermione/domain";
import { savePage } from "@/lib/local-store";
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
  if (result.source !== "fixture") return "Saving pages to Postgres is not supported yet.";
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

"use server";

import { redirect } from "next/navigation";
import { attempt } from "@/lib/attempt";
import { commit } from "@/lib/commit";
import { appendPageVersion, readPageVersions } from "@/lib/local-store";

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

const message = (error: unknown) => (error instanceof Error && error.message ? error.message : "That didn't save. Try again.");

function fieldsFrom(form: FormData) {
  const body = form.get("body");
  return { title: text(form, "title"), parentId: text(form, "parentId") || null, body: typeof body === "string" ? body : "", icon: text(form, "icon") || null };
}

export async function createPage(slug: string, state: PageFormState, form: FormData): Promise<PageFormState> {
  let pageSlug: string;
  try {
    ({ slug: pageSlug } = await commit(slug, { type: "page.create", ...fieldsFrom(form) }));
  } catch (error) {
    return failed(state, form, message(error));
  }
  redirect(`/w/${slug}/pages/${pageSlug}`);
}

export async function updatePage(slug: string, pageId: string, state: PageFormState, form: FormData): Promise<PageFormState> {
  let pageSlug: string;
  try {
    const { icon: _icon, ...fields } = fieldsFrom(form);
    const result = await commit(slug, { type: "page.update", pageId, ...fields });
    if (result.previous) await appendPageVersion(slug, pageId, result.previous);
    pageSlug = result.slug;
  } catch (error) {
    return failed(state, form, message(error));
  }
  redirect(`/w/${slug}/pages/${pageSlug}`);
}

/** Make an older version current. The page as it is now goes into history first. */
export async function restorePageVersion(slug: string, pageId: string, version: number) {
  return attempt(async () => {
    const older = (await readPageVersions(slug, pageId))[version - 1];
    if (!older) throw new Error("That version no longer exists.");
    const result = await commit(slug, { type: "page.restore", pageId, older });
    await appendPageVersion(slug, pageId, result.previous);
    return result.slug;
  });
}

/** Put a page under `parentId` (null for the top level), before `beforeId` among its new siblings. */
export async function movePage(slug: string, pageId: string, parentId: string | null, beforeId: string | null) {
  return attempt(() => commit(slug, { type: "page.move", pageId, parentId, beforeId }));
}

export async function setPageLook(slug: string, pageId: string, look: { icon?: string | null; cover?: string | null }) {
  return attempt(() => commit(slug, { type: "page.look", pageId, ...look }));
}

export async function setPageArchived(slug: string, pageId: string, archived: boolean) {
  return attempt(() => commit(slug, { type: "page.archive", pageId, archived }));
}

/** Move a page to the Trash (C24). Its subpages move up to its parent. */
export async function deletePage(slug: string, pageId: string) {
  const outcome = await attempt(() => commit(slug, { type: "page.delete", pageId }));
  if (!outcome.ok) return outcome;
  redirect(`/w/${slug}/pages`);
}

/** Move a page to the Trash and stay where you are (C19 right-click menu). */
export async function trashPage(slug: string, pageId: string) {
  return attempt(() => commit(slug, { type: "page.delete", pageId }));
}

/** Keep a page's content as a template for new pages (C34). */
export async function savePageTemplate(slug: string, template: { name: string; description?: string; icon?: string; title: string; body: string }) {
  return attempt(() => commit(slug, { type: "pageTemplate.save", ...template }));
}

export async function deletePageTemplate(slug: string, id: string) {
  return attempt(() => commit(slug, { type: "pageTemplate.delete", id }));
}

/** Labels and privacy for a page (C35). */
export async function setPageMeta(slug: string, pageId: string, meta: { labels?: string[]; private?: boolean }) {
  return attempt(() => commit(slug, { type: "page.meta", pageId, ...meta }));
}

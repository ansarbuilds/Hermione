import "server-only";
import { revalidatePath } from "next/cache";
import type { Change, ResultOf } from "@hermione/core";
import { library } from "./local-store";

// Every change goes through the core (packages/core) via the library, which
// checks permission, validates, edits the workspace and saves it. Server
// actions are thin wrappers around these.

export async function commit<C extends Change>(slug: string, change: C, options: { revalidate?: boolean } = {}): Promise<ResultOf<C["type"]>> {
  const result = await library.commit(slug, change);
  if (options.revalidate !== false) revalidatePath(`/w/${slug}`, "layout");
  return result;
}

/** Several changes saved together: one save, one undo step. All or nothing. */
export async function commitAll(slug: string, changes: Change[]): Promise<unknown[]> {
  const results = await library.commitAll(slug, changes);
  revalidatePath(`/w/${slug}`, "layout");
  return results;
}

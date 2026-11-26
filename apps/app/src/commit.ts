import type { Change, ResultOf } from "@hermione/core";
import { live } from "./data";

// Stands in for apps/web/lib/commit.ts. The change shows at once and saves in
// the background (live.ts); the promise settles when it is saved, or rejects
// after rolling it back. `revalidate` is for the Next.js version; here pages
// always re-render.

export async function commit<C extends Change>(slug: string, change: C, _options: { revalidate?: boolean } = {}): Promise<ResultOf<C["type"]>> {
  return live.commit(slug, change);
}

/** Several changes saved together: one save, one undo step. All or nothing. */
export function commitAll(slug: string, changes: Change[]): Promise<unknown[]> {
  return live.commitAll(slug, changes);
}

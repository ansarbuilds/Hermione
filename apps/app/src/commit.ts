import type { Change, ResultOf } from "@hermione/core";
import { library, refreshData } from "./data";

// Stands in for apps/web/lib/commit.ts: the same library call, then the
// page cache reloads before this returns (see data.ts).

export async function commit<C extends Change>(slug: string, change: C, options: { revalidate?: boolean } = {}): Promise<ResultOf<C["type"]>> {
  const result = await library.commit(slug, change);
  if (options.revalidate !== false) await refreshData();
  return result;
}

export async function commitAll(slug: string, changes: Change[]): Promise<unknown[]> {
  const results = await library.commitAll(slug, changes);
  await refreshData();
  return results;
}

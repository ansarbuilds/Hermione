import "server-only";
import { applyDraft, context, CoreError, type Change, type ChangeRecord, type ResultOf } from "@hermione/core";
import { revalidatePath } from "next/cache";
import { mutateWorkspace } from "./local-store";
import { currentMember } from "./workspace";

/**
 * Make one change through the core: permission, rules and activity live in
 * @hermione/core; this saves the result and refreshes the screens.
 */
export async function commit<C extends Change>(slug: string, change: C, options: { revalidate?: boolean } = {}): Promise<ResultOf<C["type"]>> {
  let out: { record: ChangeRecord; result: ResultOf<C["type"]> } | undefined;
  await mutateWorkspace(slug, (draft) => {
    const actor = currentMember(draft);
    if (!actor) throw new CoreError("You don't have permission to do that.", "not_allowed");
    out = applyDraft(draft, change, context(actor.user.id));
  });
  if (options.revalidate !== false) revalidatePath(`/w/${slug}`, "layout");
  return out!.result;
}

/** Several changes saved together: one save, one undo step. All or nothing. */
export async function commitAll(slug: string, changes: Change[]): Promise<unknown[]> {
  const results: unknown[] = [];
  if (!changes.length) return results;
  await mutateWorkspace(slug, (draft) => {
    const actor = currentMember(draft);
    if (!actor) throw new CoreError("You don't have permission to do that.", "not_allowed");
    const ctx = context(actor.user.id);
    for (const change of changes) results.push(applyDraft(draft, change, ctx).result);
  });
  revalidatePath(`/w/${slug}`, "layout");
  return results;
}

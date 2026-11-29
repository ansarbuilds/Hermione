import type { Workspace } from "@hermione/domain";
import { applyDraft, type Change, type ResultOf } from "./changes";
import { CoreError, newSeed, seededContext, type Seed } from "./context";
import type { Library } from "./library";
import { currentMember } from "./member";

// Changes show the moment they are made, then save in the background.
//
// The app shows each workspace as it was last saved, with the changes still
// saving applied on top. A change applies to the screen at once; when its save
// finishes the saved copy is read again. If the save fails, only that change
// drops out, the screen goes back to what is saved, and the error goes to the
// caller (which shows it as a toast). A change keeps the time and ids it was
// shown with when it is saved (Seed), so a new issue has the same id on screen
// and on disk.

type Pending = { slug: string; changes: Change[]; seed: Seed };

/** Apply changes to a copy of `workspace`, as the person using it. Throws CoreError when they are refused. */
function applied(workspace: Workspace, changes: Change[], seed: Seed): { workspace: Workspace; results: unknown[] } {
  const draft = structuredClone(workspace);
  const actor = currentMember(draft);
  if (!actor) throw new CoreError("You don't have permission to do that.", "not_allowed");
  const ctx = seededContext(actor.user.id, seed);
  const results = changes.map((change) => applyDraft(draft, change, ctx).result);
  return { workspace: draft, results };
}

export function createLive(library: Library) {
  const saved = new Map<string, Workspace>();
  const shown = new Map<string, Workspace>();
  const pending: Pending[] = [];
  const listeners = new Set<() => void>();
  // Saves started and not yet finished (read back), whether or not the workspace was on screen.
  let inflight = 0;

  const notify = () => {
    for (const listener of listeners) listener();
  };

  /** Shown = saved + whatever is still saving, in order. A change that no longer applies is left out. */
  function rebuild(slug: string) {
    let workspace = saved.get(slug);
    if (!workspace) {
      shown.delete(slug);
      return;
    }
    for (const item of pending) {
      if (item.slug !== slug) continue;
      try {
        workspace = applied(workspace, item.changes, item.seed).workspace;
      } catch {
        // Its save will fail too, and say why.
      }
    }
    shown.set(slug, workspace);
  }

  /** Read a workspace from the store. */
  async function load(slug: string): Promise<Workspace | null> {
    const workspace = await library.readWorkspace(slug);
    if (workspace) saved.set(slug, workspace);
    else saved.delete(slug);
    rebuild(slug);
    return shown.get(slug) ?? null;
  }

  /** Read every loaded workspace again (after a save elsewhere, an undo, another window), then re-render. */
  async function refresh() {
    await Promise.all([...saved.keys()].map(load));
    notify();
  }

  /** Several changes as one: shown together, saved together, one undo step. */
  async function commitAll(slug: string, changes: Change[]): Promise<unknown[]> {
    if (!changes.length) return [];
    inflight += 1;
    const seed = newSeed();
    const current = shown.get(slug);
    const item: Pending = { slug, changes, seed };
    if (current) {
      // Refused changes (no permission, bad input) fail here, before anything is saved.
      try {
        shown.set(slug, applied(current, changes, seed).workspace);
      } catch (error) {
        inflight -= 1;
        notify();
        throw error;
      }
      pending.push(item);
    }
    notify();
    try {
      return await library.commitAll(slug, changes, seed);
    } catch (error) {
      // A refusal ("Add a summary.") already says what to do. Anything else
      // is the disk or the store failing; say the change is gone again.
      if (error instanceof CoreError || !current) throw error;
      const reason = error instanceof Error && error.message ? ` (${error.message})` : "";
      throw new Error(`That change couldn't be saved, so it has been undone${reason}.`, { cause: error });
    } finally {
      const index = pending.indexOf(item);
      if (index >= 0) pending.splice(index, 1);
      await load(slug).catch(() => rebuild(slug));
      inflight -= 1;
      notify();
    }
  }

  async function commit<C extends Change>(slug: string, change: C): Promise<ResultOf<C["type"]>> {
    const [result] = await commitAll(slug, [change]);
    return result as ResultOf<C["type"]>;
  }

  return {
    load,
    refresh,
    commit,
    commitAll,
    /** The workspace as shown, or null when it isn't loaded. Same object until something changes. */
    get: (slug: string) => shown.get(slug) ?? null,
    /** Saves still running, across all workspaces. Leaving the page before they finish would lose them. */
    saving: () => inflight,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

export type Live = ReturnType<typeof createLive>;

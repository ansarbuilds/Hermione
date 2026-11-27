import type { Issue, Page, Workspace } from "@hermione/domain";

/**
 * Undo history keeps only what changed, not a copy of the whole project.
 * A patch turns the newer workspace back into the older one.
 */
export type UndoPatch = {
  kind: "patch";
  /** Top-level fields as they were (issues and pages are handled below). */
  fields: Partial<Record<keyof Workspace, unknown>>;
  /** Fields that didn't exist before. */
  unset: (keyof Workspace)[];
  issues: { put: Issue[]; drop: string[] };
  pages: { put: Page[]; drop: string[] };
  /** What the step undoes, in plain words, and when it was made (C25). */
  label?: string;
  at?: string;
};

/** A legacy entry was a whole workspace. */
export type UndoEntry = UndoPatch | Workspace;

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

function diffList<T extends { id: string }>(before: T[], after: T[]) {
  const was = new Map(before.map((item) => [item.id, item]));
  const now = new Map(after.map((item) => [item.id, item]));
  const put: T[] = [];
  const drop: string[] = [];
  for (const [id, item] of was) {
    const next = now.get(id);
    if (!next || !same(item, next)) put.push(item);
  }
  for (const id of now.keys()) if (!was.has(id)) drop.push(id);
  return { put, drop };
}

/** The patch that turns `after` back into `before`. */
export function makePatch(before: Workspace, after: Workspace): UndoPatch {
  const fields: UndoPatch["fields"] = {};
  const unset: UndoPatch["unset"] = [];
  const keys = new Set([...Object.keys(before), ...Object.keys(after)] as (keyof Workspace)[]);
  for (const key of keys) {
    if (key === "issues" || key === "pages") continue;
    if (!(key in before)) unset.push(key);
    else if (!same(before[key], after[key])) fields[key] = before[key];
  }
  return { kind: "patch", fields, unset, issues: diffList(before.issues, after.issues), pages: diffList(before.pages, after.pages) };
}

function applyList<T extends { id: string }>(items: T[], change: { put: T[]; drop: string[] }): T[] {
  const drop = new Set(change.drop);
  const put = new Map(change.put.map((item) => [item.id, item]));
  const out = items.filter((item) => !drop.has(item.id)).map((item) => put.get(item.id) ?? item);
  const present = new Set(out.map((item) => item.id));
  for (const item of change.put) if (!present.has(item.id)) out.push(item);
  return out;
}

export function applyPatch(workspace: Workspace, patch: UndoPatch): Workspace {
  const next = { ...workspace, ...(patch.fields as Partial<Workspace>) } as Workspace;
  for (const key of patch.unset) delete (next as Partial<Workspace>)[key];
  next.issues = applyList(workspace.issues, patch.issues);
  next.pages = applyList(workspace.pages, patch.pages);
  return next;
}

export function isPatch(entry: UndoEntry): entry is UndoPatch {
  return (entry as UndoPatch).kind === "patch";
}

/** Step `current` back through one entry (patch or legacy snapshot). */
export function restore(current: Workspace, entry: UndoEntry): Workspace {
  return isPatch(entry) ? applyPatch(current, entry) : entry;
}

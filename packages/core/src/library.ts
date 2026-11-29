import { demoWorkspace, normalizeWorkspace, type Issue, type Page, type Workspace } from "@hermione/domain";
import { fromRecord, isRecord, toRecord, type WorkspaceRecord } from "./records";
import { applyDraft, type Change, type ResultOf } from "./changes";
import { context, CoreError, seededContext, type Seed } from "./context";
import { currentMember } from "./member";
import type { Store } from "./store";
import { describeChange } from "./change-labels";
import { isPatch, makePatch, restore, type UndoEntry, type UndoPatch } from "./undo-patch";

// Hermione's library: every workspace, its history and settings, kept in one
// document, "workspace", in a Store (a folder on disk, IndexedDB in a
// browser, or the Rust store in the desktop and mobile apps).
//
// Version 3 keeps every list keyed by id (packages/core/src/records.ts), so
// changes from two devices can merge. Version 2 kept arrays, and version 1
// kept only what differed from the built-in sample; both upgrade on first
// read, and the old file is kept in backups/ the first time v3 is saved.

export type PageVersion = {
  title: string;
  body: string;
  authorId: string;
  savedAt: string;
  /** Kept by sync when two devices wrote the page at once (E9): this device's side, or the other's. */
  conflict?: "mine" | "theirs";
};

/**
 * The newest conflict pair in a page's history, as 1-based version numbers,
 * while nobody has edited the page since (an edit adds a version after it).
 */
export function openConflict(versions: PageVersion[]): { mine: number; theirs: number } | null {
  const n = versions.length;
  const last = versions[n - 1];
  const before = versions[n - 2];
  if (!last || !before) return null;
  if (last.conflict === "theirs" && before.conflict === "mine") return { mine: n - 1, theirs: n };
  if (last.conflict === "mine" && before.conflict === "theirs") return { mine: n, theirs: n - 1 };
  return null;
}

export type StoreV3 = {
  version: 3;
  /** Goes up by one on every save; lets an open window notice someone else's change. */
  revision: number;
  workspaces: Record<string, WorkspaceRecord>;
  /** Earlier versions of each page, oldest first. */
  pageVersions: Record<string, Record<string, PageVersion[]>>;
  /** Slugs in sidebar order. */
  order: string[];
  /** Sample slugs the person removed, so they don't come back on the next read. */
  removed: string[];
  lastOpened: string | null;
  /** Who uses this copy of Hermione; set on first run. */
  profile?: Profile | null;
  /** Where the assistant's model lives, if anywhere. */
  assistant?: AssistantConfig;
  /** A Hermione Pro licence key, checked offline (lib/license.ts). */
  license?: string | null;
};

export type AssistantConfig = {
  /**
   * "builtin" uses only the command engine; "local" also asks a model server
   * you run; "hermione" runs Hermione's own model, which the app manages (Pro).
   */
  provider: "builtin" | "local" | "hermione";
  /** An OpenAI-compatible server, e.g. llama.cpp's llama-server or Ollama. */
  baseUrl: string;
  model: string;
  /** Which of Hermione's own models to run (an id from the model list). */
  hermioneModel?: string;
  /** Let the model look things up online (Pro). Only search words leave the machine. */
  web?: WebConfig;
  /**
   * Keep what the assistant saw with each logged action, so the log can be
   * exported as training data (D14). Off by default; nothing leaves the machine.
   */
  learn?: boolean;
};

/** One request the assistant acted on (D17), newest last in the log. */
export type AssistantLogEntry = {
  id: string;
  at: string;
  slug: string;
  request: string;
  source: "builtin" | "model";
  calls: { tool: string; args: Record<string, unknown> }[];
  results: { ok: boolean; text: string }[];
  changes: number;
  /** Set when the person pressed Undo on this answer. */
  undone?: boolean;
  /** Earlier turns and the project context the model saw; only with `learn` on. */
  history?: { role: "user" | "assistant"; content: string }[];
  context?: string;
};

export type WebConfig = {
  enabled: boolean;
  /** SearXNG is free and can be self-hosted; Brave needs your API key. */
  engine: "searxng" | "brave";
  searxngUrl: string;
  braveKey: string;
};

export type Profile = {
  name: string;
  handle: string;
  role: string;
  focus: string[];
  setupAt: string;
};

type LegacyWorkspace = {
  issues?: Record<string, Issue>;
  pages?: Record<string, Page>;
  pageVersions?: Record<string, PageVersion[]>;
};

export const defaultAssistant: AssistantConfig = { provider: "builtin", baseUrl: "http://127.0.0.1:8080", model: "hermione" };

/** Everything the app reads and saves, on top of any Store. Writes run one at a time. */
export function createLibrary(store: Store) {
  const storeDoc = "workspace";
  const undoDoc = "undo";
  const undoDepth = 30;
  const backupName = /^workspace-\d{4}-\d{2}-\d{2}$/;

  type UndoStore = Record<string, { undo: UndoEntry[]; redo: UndoEntry[] }>;
  const keepBackups = 14;

  async function readJson(name: string): Promise<unknown> {
    try {
      const text = await store.read(name);
      return text === null ? null : JSON.parse(text);
    } catch (error) {
      console.error(`Could not read ${name}; ignoring it.`, error);
      return null;
    }
  }

  function emptyStore(): StoreV3 {
    return { version: 3, revision: 0, workspaces: {}, pageVersions: {}, order: [], removed: [], lastOpened: null };
  }

  /** Turn a version 1 file (changes on top of the sample) into whole workspaces. */
  async function migrate(legacy: Record<string, LegacyWorkspace>): Promise<StoreV3> {
    const data = emptyStore();
    const moves = (await readJson("board-moves")) as Record<string, Record<string, string>> | null;
    const slug = demoWorkspace.slug;
    const saved = legacy[slug] ?? {};
    const statusIds = new Set(demoWorkspace.workflow.statuses.map((status) => status.id));
    const sampleIssueIds = new Set(demoWorkspace.issues.map((issue) => issue.id));
    const samplePageIds = new Set(demoWorkspace.pages.map((page) => page.id));
    const issues = [
      ...demoWorkspace.issues.map((issue) => {
        if (saved.issues?.[issue.id]) return saved.issues[issue.id]!;
        const statusId = moves?.[slug]?.[issue.id];
        return statusId && statusIds.has(statusId) ? { ...issue, statusId } : issue;
      }),
      ...Object.values(saved.issues ?? {}).filter((issue) => !sampleIssueIds.has(issue.id)),
    ];
    const pages = [
      ...demoWorkspace.pages.map((page) => saved.pages?.[page.id] ?? page),
      ...Object.values(saved.pages ?? {}).filter((page) => !samplePageIds.has(page.id)),
    ];
    if (saved.issues || saved.pages || moves?.[slug]) {
      data.workspaces[slug] = toRecord({ ...demoWorkspace, issues, pages });
      data.order = [slug];
    }
    if (saved.pageVersions) data.pageVersions[slug] = saved.pageVersions;
    return data;
  }

  /** A v2 or v3 file's contents as v3. Throws when it isn't a Hermione file. */
  function upgrade(parsed: Record<string, unknown>): StoreV3 {
    if ((parsed.version !== 2 && parsed.version !== 3) || !parsed.workspaces || typeof parsed.workspaces !== "object") {
      throw new Error("That file isn't a Hermione export.");
    }
    const workspaces: Record<string, WorkspaceRecord> = {};
    for (const [slug, saved] of Object.entries(parsed.workspaces as Record<string, unknown>)) {
      workspaces[slug] = isRecord(saved) ? saved : toRecord(saved as Workspace);
    }
    return { ...emptyStore(), ...(parsed as Partial<StoreV3>), version: 3, workspaces };
  }

  /** The version of the file on disk when it was last read; an older one is backed up before the first v3 save. */
  let fileVersion: number | null = null;

  async function readStore(): Promise<StoreV3> {
    const parsed = (await readJson(storeDoc)) as Record<string, unknown> | null;
    if (!parsed || typeof parsed !== "object") {
      fileVersion = null;
      // The very first version saved only board moves, in board-moves.json.
      if ((await store.size("board-moves")) !== null) return migrate({});
      return emptyStore();
    }
    fileVersion = typeof parsed.version === "number" ? parsed.version : 1;
    if (parsed.version === 2 || parsed.version === 3) return upgrade(parsed);
    return migrate(parsed as Record<string, LegacyWorkspace>);
  }

  /** The owner of every workspace is the person using the app: show their name and handle. */
  function asYou(workspace: Workspace, profile: Profile | null | undefined): Workspace {
    if (!profile) return workspace;
    const owner = workspace.memberships.find((membership) => membership.orgRole === "owner")?.userId;
    if (!owner) return workspace;
    return {
      ...workspace,
      users: workspace.users.map((user) => (user.id === owner ? { ...user, name: profile.name, handle: profile.handle } : user)),
    };
  }

  /** A workspace as stored, or the built-in sample when it was never changed. */
  function workspaceIn(store: StoreV3, slug: string): Workspace | null {
    const saved = store.workspaces[slug];
    if (saved) return asYou(fromRecord(saved), store.profile);
    if (slug === demoWorkspace.slug && !store.removed.includes(slug)) return asYou(normalizeWorkspace(demoWorkspace), store.profile);
    return null;
  }

  async function readProfile(): Promise<Profile | null> {
    return (await readStore()).profile ?? null;
  }

  function saveProfile(profile: Profile): Promise<void> {
    return write((store) => {
      store.profile = profile;
    });
  }

  async function readWorkspace(slug: string): Promise<Workspace | null> {
    return workspaceIn(await readStore(), slug);
  }

  async function readRevision(): Promise<number> {
    return (await readStore()).revision;
  }

  async function listWorkspaces(): Promise<{ slug: string; name: string; key: string; icon?: string | null; color?: string | null; archived?: boolean }[]> {
    const store = await readStore();
    const slugs = [...store.order];
    if (!store.removed.includes(demoWorkspace.slug) && !slugs.includes(demoWorkspace.slug)) slugs.unshift(demoWorkspace.slug);
    for (const slug of Object.keys(store.workspaces)) if (!slugs.includes(slug)) slugs.push(slug);
    return slugs
      .map((slug) => workspaceIn(store, slug))
      .filter((workspace): workspace is Workspace => Boolean(workspace))
      .map((workspace) => ({ slug: workspace.slug, name: workspace.project.name, key: workspace.project.key, icon: workspace.project.icon ?? null, color: workspace.project.color ?? null, archived: Boolean(workspace.project.archived) }));
  }

  async function lastOpenedWorkspace(): Promise<string | null> {
    const store = await readStore();
    const list = await listWorkspaces();
    if (store.lastOpened && list.some((item) => item.slug === store.lastOpened)) return store.lastOpened;
    return list[0]?.slug ?? null;
  }

  async function readPageVersions(slug: string, pageId: string): Promise<PageVersion[]> {
    return (await readStore()).pageVersions[slug]?.[pageId] ?? [];
  }

  /** The whole file, with the built-in sample filled in when it was never changed. */
  async function exportStore(): Promise<StoreV3> {
    const data = await readStore();
    for (const item of await listWorkspaces()) {
      if (!data.workspaces[item.slug]) data.workspaces[item.slug] = toRecord(workspaceIn(data, item.slug)!);
    }
    return data;
  }

  // ------------------------------------------------------------------ writes

  // Writes run one after another so two quick saves can't overwrite each other.
  let queue: Promise<unknown> = Promise.resolve();

  const today = () => new Date().toISOString().slice(0, 10);

  /** Keep one copy of the file per day, the last two weeks of them. */
  async function backupToday() {
    const name = `backups/workspace-${today()}`;
    if ((await store.size(name)) !== null) return;
    const current = await store.read(storeDoc);
    if (current === null) return;
    await store.write(name, current);
    const days = (await store.list("backups/workspace-")).filter((item) => backupName.test(item.slice("backups/".length)));
    for (const old of days.slice(0, Math.max(0, days.length - keepBackups))) await store.remove(old);
  }

  /** Save the file. The first save after reading an older version keeps that version in backups/. */
  async function save(data: StoreV3) {
    if (fileVersion !== null && fileVersion < 3) {
      const old = await store.read(storeDoc);
      if (old !== null) await store.write(`backups/workspace-v${fileVersion}-${today()}`, old);
    }
    await store.write(storeDoc, JSON.stringify(data, null, 2));
    fileVersion = 3;
  }

  function write<T>(change: (store: StoreV3) => T): Promise<T> {
    const run = queue.then(async () => {
      const data = await readStore();
      const result = change(data);
      data.revision += 1;
      await backupToday();
      await save(data);
      return result;
    });
    queue = run.catch(() => {});
    return run;
  }

  async function readUndo(): Promise<UndoStore> {
    return ((await readJson(undoDoc)) as UndoStore | null) ?? {};
  }

  async function writeUndo(stacks: UndoStore) {
    await store.write(undoDoc, JSON.stringify(stacks));
  }

  /** Remember how to get back to `before`. A new change clears redo. */
  async function pushUndo(slug: string, before: Workspace, after: Workspace, label?: string) {
    const patch: UndoPatch = { ...makePatch(before, after), ...(label ? { label } : {}), at: new Date().toISOString() };
    // Nothing changed (say, a form saved as it was): no step to undo.
    if (!Object.keys(patch.fields).length && !patch.unset.length && !patch.issues.put.length && !patch.issues.drop.length && !patch.pages.put.length && !patch.pages.drop.length) return;
    const stacks = await readUndo();
    const entry = (stacks[slug] ??= { undo: [], redo: [] });
    entry.undo = [...entry.undo, patch].slice(-undoDepth);
    entry.redo = [];
    await writeUndo(stacks);
  }

  /** Forget a workspace's undo history (used after filling a new project from a template). */
  function clearUndo(slug: string): Promise<void> {
    const run = queue.then(async () => {
      const stacks = await readUndo();
      if (!stacks[slug]) return;
      delete stacks[slug];
      await writeUndo(stacks);
    });
    queue = run.catch(() => {});
    return run;
  }

  /** Merge the last `count` undo steps into one, so a single Undo reverts a batch of changes. */
  function squashUndo(slug: string, count: number): Promise<void> {
    const run = queue.then(async () => {
      if (count < 2) return;
      const stacks = await readUndo();
      const entry = stacks[slug];
      if (!entry || entry.undo.length < count) return;
      const current = workspaceIn(await readStore(), slug);
      if (!current) return;
      let earliest = current;
      for (const step of entry.undo.slice(-count).reverse()) earliest = restore(earliest, step);
      entry.undo = [...entry.undo.slice(0, entry.undo.length - count), makePatch(earliest, current)];
      await writeUndo(stacks);
    });
    queue = run.catch(() => {});
    return run;
  }

  /**
   * A marker for "what's there now": when the newest undo step was saved, or,
   * for an older step with no time on it, how deep the history was
   * (`depth:N`). Null when there is no history yet.
   */
  async function undoMarker(slug: string): Promise<string | null> {
    const steps = (await readUndo())[slug]?.undo ?? [];
    const top = steps.at(-1);
    if (!top) return null;
    return isPatch(top) && top.at ? top.at : `depth:${steps.length}`;
  }

  /** Where the steps saved after `before` start, or -1 when that can't be known. */
  function stepsAfter(steps: UndoEntry[], before: string | null): number {
    if (!before) return 0;
    if (before.startsWith("depth:")) {
      const depth = Number(before.slice(6));
      // A full history may have dropped old steps, so the count no longer says where "before" was.
      return Number.isInteger(depth) && depth <= steps.length && steps.length < undoDepth ? depth : -1;
    }
    const index = steps.findIndex((step) => isPatch(step) && step.at === before);
    // Gone from a full history: every step left was saved after it.
    if (index < 0) return steps.length >= undoDepth ? 0 : -1;
    return index + 1;
  }

  /**
   * Fold every undo step saved after `before` into one, labelled, so one answer
   * from the assistant is one Undo however many saves it made. Returns the
   * folded step's marker, or null when nothing was saved.
   */
  function foldUndoSince(slug: string, before: string | null, label: string): Promise<string | null> {
    const run = queue.then(async () => {
      const stacks = await readUndo();
      const entry = stacks[slug];
      if (!entry?.undo.length) return null;
      const from = stepsAfter(entry.undo, before);
      // Never fold in steps that came before the answer: one Undo must take back only what it did.
      if (from < 0) return null;
      const steps = entry.undo.slice(from);
      if (!steps.length) return null;
      const current = workspaceIn(await readStore(), slug);
      if (!current) return null;
      let earliest = current;
      for (const step of [...steps].reverse()) earliest = restore(earliest, step);
      const at = new Date(Date.now() + 1).toISOString();
      entry.undo = [...entry.undo.slice(0, from), { ...makePatch(earliest, current), label, at }];
      await writeUndo(stacks);
      return at;
    });
    queue = run.catch(() => {});
    return run as Promise<string | null>;
  }

  /** Undo the step with this marker, only if nothing has been saved since. Checked and undone in one go, so no save can slip in between. */
  function undoIfNewest(slug: string, marker: string): Promise<"undone" | "later" | "gone"> {
    const run = queue.then(async () => {
      const entry = (await readUndo())[slug];
      const index = entry?.undo.findIndex((step) => isPatch(step) && step.at === marker) ?? -1;
      if (index < 0) return "gone" as const;
      if (index !== entry!.undo.length - 1) return "later" as const;
      return (await stepNow(slug, "undo", 1)) ? ("undone" as const) : ("gone" as const);
    });
    queue = run.catch(() => {});
    return run;
  }

  async function undoDepthFor(slug: string): Promise<{ undo: number; redo: number }> {
    const entry = (await readUndo())[slug];
    return { undo: entry?.undo.length ?? 0, redo: entry?.redo.length ?? 0 };
  }

  /** The undo and redo steps, newest first, as labels (C25). */
  async function undoHistory(slug: string): Promise<{ undo: { label: string; at: string | null }[]; redo: { label: string; at: string | null }[] }> {
    const entry = (await readUndo())[slug];
    const shown = (list: UndoEntry[] | undefined) => [...(list ?? [])].reverse().map((step) => ({ label: (isPatch(step) && step.label) || "A change", at: (isPatch(step) && step.at) || null }));
    return { undo: shown(entry?.undo), redo: shown(entry?.redo) };
  }

  /** Step back (or forward, with `redo`) `count` saved changes. Resolves false when there is nothing to do. */
  function stepHistory(slug: string, direction: "undo" | "redo", count = 1): Promise<boolean> {
    const run = queue.then(() => stepNow(slug, direction, count));
    queue = run.catch(() => {});
    return run;
  }

  /** Step through the history; the caller holds the queue. */
  async function stepNow(slug: string, direction: "undo" | "redo", count: number): Promise<boolean> {
    {
      const stacks = await readUndo();
      const entry = stacks[slug];
      const from = direction === "undo" ? entry?.undo : entry?.redo;
      if (!entry || !from?.length) return false;
      const data = await readStore();
      let current = workspaceIn(data, slug);
      if (!current) return false;
      let target = current;
      for (let i = 0; i < Math.max(1, count) && from.length; i++) {
        const step = from.pop()!;
        target = normalizeWorkspace(restore(current, step));
        const back: UndoPatch = { ...makePatch(current, target), ...(isPatch(step) && step.label ? { label: step.label } : {}), ...(isPatch(step) && step.at ? { at: step.at } : {}) };
        (direction === "undo" ? entry.redo : entry.undo).push(back);
        current = target;
      }
      data.workspaces[slug] = toRecord(target);
      data.revision += 1;
      await save(data);
      await writeUndo(stacks);
      return true;
    }
  }

  /**
   * Change one workspace. `change` gets a normalized copy and returns the next
   * version (or mutates and returns nothing). Resolves with what was saved.
   */
  function mutateWorkspace(slug: string, change: (workspace: Workspace) => Workspace | void, label?: string | ((before: Workspace) => string)): Promise<Workspace> {
    return write((store) => {
      const current = workspaceIn(store, slug);
      if (!current) throw new Error(`Workspace ${slug} not found`);
      const draft = structuredClone(current);
      const next = normalizeWorkspace(change(draft) ?? draft);
      store.workspaces[slug] = toRecord(next);
      if (!store.order.includes(slug)) store.order.push(slug);
      return { next, before: current };
    }).then(async ({ next, before }) => {
      await pushUndo(slug, before, next, typeof label === "function" ? label(before) : label).catch(() => {});
      return next;
    });
  }

  function saveIssue(slug: string, issue: Issue): Promise<Workspace> {
    return mutateWorkspace(slug, (workspace) => {
      const index = workspace.issues.findIndex((item) => item.id === issue.id);
      if (index >= 0) workspace.issues[index] = issue;
      else workspace.issues.push(issue);
    });
  }

  /** Saves a page. When `previous` is given, it is kept in the page's history. */
  function savePage(slug: string, page: Page, previous: Page | null): Promise<Workspace> {
    let before: Workspace | null = null;
    return write((store) => {
      const current = workspaceIn(store, slug);
      if (!current) throw new Error(`Workspace ${slug} not found`);
      before = structuredClone(current);
      const index = current.pages.findIndex((item) => item.id === page.id);
      if (index >= 0) current.pages[index] = page;
      else current.pages.push(page);
      store.workspaces[slug] = toRecord(current);
      if (!store.order.includes(slug)) store.order.push(slug);
      if (previous) {
        const versions = (store.pageVersions[slug] ??= {});
        (versions[page.id] ??= []).push({
          title: previous.title,
          body: previous.body,
          authorId: previous.authorId,
          savedAt: previous.updatedAt,
        });
      }
      return current;
    }).then(async (saved) => {
      if (before) await pushUndo(slug, before, saved).catch(() => {});
      return saved;
    });
  }

  /** Keep a page's earlier content in its history (after an edit through the core). */
  function appendPageVersion(slug: string, pageId: string, version: PageVersion): Promise<void> {
    return write((store) => {
      const versions = (store.pageVersions[slug] ??= {});
      (versions[pageId] ??= []).push(version);
    });
  }

  function createWorkspace(workspace: Workspace): Promise<void> {
    return write((store) => {
      if (workspaceIn(store, workspace.slug)) throw new Error("A workspace with that address already exists.");
      store.workspaces[workspace.slug] = toRecord(workspace);
      store.order.push(workspace.slug);
      store.removed = store.removed.filter((slug) => slug !== workspace.slug);
      store.lastOpened = workspace.slug;
    });
  }

  function deleteWorkspace(slug: string): Promise<void> {
    return write((store) => {
      delete store.workspaces[slug];
      delete store.pageVersions[slug];
      store.order = store.order.filter((item) => item !== slug);
      if (slug === demoWorkspace.slug && !store.removed.includes(slug)) store.removed.push(slug);
      if (store.lastOpened === slug) store.lastOpened = null;
    });
  }

  /** Put the built-in sample back the way it ships. */
  function resetSample(): Promise<void> {
    return write((store) => {
      delete store.workspaces[demoWorkspace.slug];
      delete store.pageVersions[demoWorkspace.slug];
      store.removed = store.removed.filter((slug) => slug !== demoWorkspace.slug);
      if (!store.order.includes(demoWorkspace.slug)) store.order.unshift(demoWorkspace.slug);
    });
  }

  function rememberOpened(slug: string): Promise<void> {
    return write((store) => {
      store.lastOpened = slug;
    });
  }

  /**
   * Replace every workspace with an export's. The data as it was is kept as a
   * backup first, and undo history is cleared (its steps belong to the old data).
   */
  async function importStore(next: unknown): Promise<void> {
    if (!next || typeof next !== "object") throw new Error("That file isn't a Hermione export.");
    upgrade(next as Record<string, unknown>);
    const run = queue.then(async () => {
      const current = await store.read(storeDoc);
      if (current !== null) await store.write(`backups/before-import-${Date.now()}`, current);
      await store.remove(undoDoc);
    });
    queue = run.catch(() => {});
    await run;
    return write((store) => {
      const parsed = upgrade(next as Record<string, unknown>);
      store.workspaces = Object.fromEntries(Object.entries(parsed.workspaces).map(([slug, record]) => [slug, toRecord(fromRecord(record))]));
      store.pageVersions = parsed.pageVersions ?? {};
      store.order = (next as Partial<StoreV3>).order ?? Object.keys(store.workspaces);
      store.removed = parsed.removed ?? [];
    });
  }

  function saveAttachmentFile(id: string, data: Uint8Array): Promise<void> {
    return store.writeBlob(id, data);
  }

  async function readAttachmentFile(id: string): Promise<Uint8Array | null> {
    if (!/^[a-zA-Z0-9-]+$/.test(id)) return null;
    return store.readBlob(id);
  }

  async function deleteAttachmentFile(id: string): Promise<void> {
    if (!/^[a-zA-Z0-9-]+$/.test(id)) return;
    await store.removeBlob(id);
  }

  /** Daily backups, newest first, as file names (workspace-2026-11-26.json). */
  async function listBackups(): Promise<{ name: string; size: number }[]> {
    const names = (await store.list("backups/workspace-")).filter((name) => backupName.test(name.slice("backups/".length)));
    const out = [];
    for (const name of names.reverse()) {
      const size = await store.size(name);
      if (size !== null) out.push({ name: `${name.slice("backups/".length)}.json`, size });
    }
    return out;
  }

  /** Make a daily backup the current file. The file as it is now is kept as a backup first. */
  function restoreBackupFile(name: string): Promise<void> {
    if (!/^workspace-\d{4}-\d{2}-\d{2}\.json$/.test(name)) return Promise.reject(new Error("That isn't a backup file."));
    const run = queue.then(async () => {
      const text = await store.read(`backups/${name.slice(0, -".json".length)}`);
      if (text === null) throw new Error("That backup couldn't be read.");
      const data = upgrade(JSON.parse(text) as Record<string, unknown>);
      const current = await store.read(storeDoc);
      if (current !== null) await store.write(`backups/before-restore-${Date.now()}`, current);
      fileVersion = 3;
      await store.write(storeDoc, JSON.stringify(data, null, 2));
      // Undo steps belong to the data before the restore.
      await store.remove(undoDoc);
    });
    queue = run.catch(() => {});
    return run;
  }


  async function readAssistantConfig(): Promise<AssistantConfig> {
    return { ...defaultAssistant, ...((await readStore()).assistant ?? {}) };
  }

  function saveAssistantConfig(config: AssistantConfig): Promise<void> {
    return write((store) => {
      store.assistant = config;
    });
  }

  // The assistant's action log lives in its own document, so the workspace
  // file stays small and the log never syncs to other devices.
  const logDoc = "assistant-log";
  const keepLog = 200;
  let logQueue: Promise<unknown> = Promise.resolve();

  async function readAssistantLog(): Promise<AssistantLogEntry[]> {
    const data = await readJson(logDoc);
    return Array.isArray(data) ? (data as AssistantLogEntry[]) : [];
  }

  function changeLog(edit: (entries: AssistantLogEntry[]) => AssistantLogEntry[]): Promise<void> {
    const run = logQueue.then(async () => {
      const entries = edit(await readAssistantLog()).slice(-keepLog);
      await store.write(logDoc, JSON.stringify(entries));
    });
    logQueue = run.catch(() => {});
    return run;
  }

  function appendAssistantLog(entry: AssistantLogEntry): Promise<void> {
    return changeLog((entries) => [...entries, entry]);
  }

  function markAssistantLogUndone(id: string): Promise<void> {
    return changeLog((entries) => entries.map((entry) => (entry.id === id ? { ...entry, undone: true } : entry)));
  }

  function clearAssistantLog(): Promise<void> {
    return changeLog(() => []);
  }

  async function readLicense(): Promise<string | null> {
    return (await readStore()).license ?? null;
  }

  function saveLicense(key: string | null): Promise<void> {
    return write((store) => {
      store.license = key;
    });
  }

  /** Apply one change from the core as the workspace's owner. Resolves with the change's result. */
  /** Apply a change and save it. `seed` repeats the time and ids it was already shown with (live.ts). */
  async function commit<C extends Change>(slug: string, change: C, seed?: Seed): Promise<ResultOf<C["type"]>> {
    let out: { result: unknown } | undefined;
    await mutateWorkspace(slug, (draft) => {
      const actor = currentMember(draft);
      if (!actor) throw new CoreError("You don't have permission to do that.", "not_allowed");
      out = applyDraft(draft, change, seed ? seededContext(actor.user.id, seed) : context(actor.user.id));
    }, (before) => describeChange(change, before));
    return out!.result as ResultOf<C["type"]>;
  }

  /** Several changes saved together: one save, one undo step. All or nothing. */
  async function commitAll(slug: string, changes: Change[], seed?: Seed): Promise<unknown[]> {
    const results: unknown[] = [];
    if (!changes.length) return results;
    await mutateWorkspace(slug, (draft) => {
      const actor = currentMember(draft);
      if (!actor) throw new CoreError("You don't have permission to do that.", "not_allowed");
      const ctx = seed ? seededContext(actor.user.id, seed) : context(actor.user.id);
      for (const change of changes) results.push(applyDraft(draft, change, ctx).result);
    }, (before) => (changes.length === 1 ? describeChange(changes[0]!, before) : `${describeChange(changes[0]!, before)} and ${changes.length - 1} more`));
    return results;
  }

  return {
    commit,
    commitAll,
    readProfile,
    saveProfile,
    readWorkspace,
    readRevision,
    listWorkspaces,
    lastOpenedWorkspace,
    readPageVersions,
    exportStore,
    clearUndo,
    squashUndo,
    undoMarker,
    foldUndoSince,
    undoIfNewest,
    undoDepthFor,
    undoHistory,
    stepHistory,
    mutateWorkspace,
    saveIssue,
    savePage,
    appendPageVersion,
    createWorkspace,
    deleteWorkspace,
    resetSample,
    rememberOpened,
    importStore,
    saveAttachmentFile,
    readAttachmentFile,
    deleteAttachmentFile,
    listBackups,
    restoreBackupFile,
    readAssistantConfig,
    saveAssistantConfig,
    readAssistantLog,
    appendAssistantLog,
    markAssistantLogUndone,
    clearAssistantLog,
    readLicense,
    saveLicense,
  };
}

export type Library = ReturnType<typeof createLibrary>;

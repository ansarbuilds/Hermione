import "server-only";
import { copyFile, cp, mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { demoWorkspace, normalizeWorkspace, type Issue, type Page, type Workspace } from "@hermione/domain";
import { makePatch, restore, type UndoEntry } from "./undo-patch";

// Everything Hermione saves lives in one JSON file on this machine.
//
// Version 2 keeps each workspace whole. Version 1 kept only the issues and
// pages that differed from the built-in sample; it is migrated on first read.

export type PageVersion = { title: string; body: string; authorId: string; savedAt: string };

type StoreV2 = {
  version: 2;
  /** Goes up by one on every save; lets an open window notice someone else's change. */
  revision: number;
  workspaces: Record<string, Workspace>;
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

// The desktop app sets HERMIONE_HOME to its own data folder. `pnpm dev` keeps using the repo.
export const dataDir = process.env.HERMIONE_HOME
  ? path.resolve(process.env.HERMIONE_HOME)
  : path.join(process.cwd(), ".hermione");
const storeFile = path.join(dataDir, "workspace.json");
const legacyMovesFile = path.join(dataDir, "board-moves.json");
const backupDir = path.join(dataDir, "backups");
const undoFile = path.join(dataDir, "undo.json");
const undoDepth = 30;

type UndoStore = Record<string, { undo: UndoEntry[]; redo: UndoEntry[] }>;
export const attachmentDir = path.join(dataDir, "attachments");
const keepBackups = 14;

async function readJson(file: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      console.error(`Could not read ${file}; ignoring it.`, error);
    }
    return null;
  }
}

function emptyStore(): StoreV2 {
  return { version: 2, revision: 0, workspaces: {}, pageVersions: {}, order: [], removed: [], lastOpened: null };
}

/** Turn a version 1 file (changes on top of the sample) into whole workspaces. */
async function migrate(legacy: Record<string, LegacyWorkspace>): Promise<StoreV2> {
  const store = emptyStore();
  const moves = (await readJson(legacyMovesFile)) as Record<string, Record<string, string>> | null;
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
    store.workspaces[slug] = normalizeWorkspace({ ...demoWorkspace, issues, pages });
    store.order = [slug];
  }
  if (saved.pageVersions) store.pageVersions[slug] = saved.pageVersions;
  return store;
}

async function readStore(): Promise<StoreV2> {
  const parsed = (await readJson(storeFile)) as Record<string, unknown> | null;
  if (!parsed || typeof parsed !== "object") return emptyStore();
  if (parsed.version === 2) {
    return { ...emptyStore(), ...(parsed as Partial<StoreV2>) } as StoreV2;
  }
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
function workspaceIn(store: StoreV2, slug: string): Workspace | null {
  const saved = store.workspaces[slug];
  if (saved) return asYou(normalizeWorkspace(saved), store.profile);
  if (slug === demoWorkspace.slug && !store.removed.includes(slug)) return asYou(normalizeWorkspace(demoWorkspace), store.profile);
  return null;
}

export async function readProfile(): Promise<Profile | null> {
  return (await readStore()).profile ?? null;
}

export function saveProfile(profile: Profile): Promise<void> {
  return write((store) => {
    store.profile = profile;
  });
}

export async function readWorkspace(slug: string): Promise<Workspace | null> {
  return workspaceIn(await readStore(), slug);
}

export async function readRevision(): Promise<number> {
  return (await readStore()).revision;
}

export async function listWorkspaces(): Promise<{ slug: string; name: string; key: string }[]> {
  const store = await readStore();
  const slugs = [...store.order];
  if (!store.removed.includes(demoWorkspace.slug) && !slugs.includes(demoWorkspace.slug)) slugs.unshift(demoWorkspace.slug);
  for (const slug of Object.keys(store.workspaces)) if (!slugs.includes(slug)) slugs.push(slug);
  return slugs
    .map((slug) => workspaceIn(store, slug))
    .filter((workspace): workspace is Workspace => Boolean(workspace))
    .map((workspace) => ({ slug: workspace.slug, name: workspace.project.name, key: workspace.project.key }));
}

export async function lastOpenedWorkspace(): Promise<string | null> {
  const store = await readStore();
  const list = await listWorkspaces();
  if (store.lastOpened && list.some((item) => item.slug === store.lastOpened)) return store.lastOpened;
  return list[0]?.slug ?? null;
}

export async function readPageVersions(slug: string, pageId: string): Promise<PageVersion[]> {
  return (await readStore()).pageVersions[slug]?.[pageId] ?? [];
}

export async function exportStore(): Promise<StoreV2> {
  const store = await readStore();
  for (const item of await listWorkspaces()) {
    if (!store.workspaces[item.slug]) store.workspaces[item.slug] = workspaceIn(store, item.slug)!;
  }
  return store;
}

// ------------------------------------------------------------------ writes

// Writes run one after another so two quick saves can't overwrite each other.
let queue: Promise<unknown> = Promise.resolve();

async function backupToday() {
  try {
    await stat(storeFile);
  } catch {
    return;
  }
  const day = new Date().toISOString().slice(0, 10);
  const target = path.join(backupDir, `workspace-${day}.json`);
  try {
    await stat(target);
    return;
  } catch {
    // No backup yet today.
  }
  await mkdir(backupDir, { recursive: true });
  await copyFile(storeFile, target);
  const files = (await readdir(backupDir)).filter((name) => name.startsWith("workspace-")).sort();
  for (const old of files.slice(0, Math.max(0, files.length - keepBackups))) {
    await rm(path.join(backupDir, old), { force: true });
  }
}

function write<T>(change: (store: StoreV2) => T): Promise<T> {
  const run = queue.then(async () => {
    const store = await readStore();
    const result = change(store);
    store.revision += 1;
    await mkdir(dataDir, { recursive: true });
    await backupToday();
    const temp = `${storeFile}.tmp`;
    await writeFile(temp, JSON.stringify(store, null, 2));
    await rename(temp, storeFile);
    return result;
  });
  queue = run.catch(() => {});
  return run;
}

async function readUndo(): Promise<UndoStore> {
  return ((await readJson(undoFile)) as UndoStore | null) ?? {};
}

async function writeUndo(stacks: UndoStore) {
  await mkdir(dataDir, { recursive: true });
  await writeFile(undoFile, JSON.stringify(stacks));
}

/** Remember how to get back to `before`. A new change clears redo. */
async function pushUndo(slug: string, before: Workspace, after: Workspace) {
  const patch = makePatch(before, after);
  // Nothing changed (say, a form saved as it was): no step to undo.
  if (!Object.keys(patch.fields).length && !patch.unset.length && !patch.issues.put.length && !patch.issues.drop.length && !patch.pages.put.length && !patch.pages.drop.length) return;
  const stacks = await readUndo();
  const entry = (stacks[slug] ??= { undo: [], redo: [] });
  entry.undo = [...entry.undo, patch].slice(-undoDepth);
  entry.redo = [];
  await writeUndo(stacks);
}

/** Forget a workspace's undo history (used after filling a new project from a template). */
export function clearUndo(slug: string): Promise<void> {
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
export function squashUndo(slug: string, count: number): Promise<void> {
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

export async function undoDepthFor(slug: string): Promise<{ undo: number; redo: number }> {
  const entry = (await readUndo())[slug];
  return { undo: entry?.undo.length ?? 0, redo: entry?.redo.length ?? 0 };
}

/** Step back (or forward, with `redo`) one saved change. Resolves false when there is nothing to do. */
export function stepHistory(slug: string, direction: "undo" | "redo"): Promise<boolean> {
  const run = queue.then(async () => {
    const stacks = await readUndo();
    const entry = stacks[slug];
    const from = direction === "undo" ? entry?.undo : entry?.redo;
    if (!entry || !from?.length) return false;
    const store = await readStore();
    const current = workspaceIn(store, slug);
    if (!current) return false;
    const target = normalizeWorkspace(restore(current, from.pop()!));
    (direction === "undo" ? entry.redo : entry.undo).push(makePatch(current, target));
    store.workspaces[slug] = target;
    store.revision += 1;
    const temp = `${storeFile}.tmp`;
    await writeFile(temp, JSON.stringify(store, null, 2));
    await rename(temp, storeFile);
    await writeUndo(stacks);
    return true;
  });
  queue = run.catch(() => {});
  return run;
}

/**
 * Change one workspace. `change` gets a normalized copy and returns the next
 * version (or mutates and returns nothing). Resolves with what was saved.
 */
export function mutateWorkspace(slug: string, change: (workspace: Workspace) => Workspace | void): Promise<Workspace> {
  return write((store) => {
    const current = workspaceIn(store, slug);
    if (!current) throw new Error(`Workspace ${slug} not found`);
    const draft = structuredClone(current);
    const next = normalizeWorkspace(change(draft) ?? draft);
    store.workspaces[slug] = next;
    if (!store.order.includes(slug)) store.order.push(slug);
    return { next, before: current };
  }).then(async ({ next, before }) => {
    await pushUndo(slug, before, next).catch(() => {});
    return next;
  });
}

export function saveIssue(slug: string, issue: Issue): Promise<Workspace> {
  return mutateWorkspace(slug, (workspace) => {
    const index = workspace.issues.findIndex((item) => item.id === issue.id);
    if (index >= 0) workspace.issues[index] = issue;
    else workspace.issues.push(issue);
  });
}

/** Saves a page. When `previous` is given, it is kept in the page's history. */
export function savePage(slug: string, page: Page, previous: Page | null): Promise<Workspace> {
  let before: Workspace | null = null;
  return write((store) => {
    const current = workspaceIn(store, slug);
    if (!current) throw new Error(`Workspace ${slug} not found`);
    before = structuredClone(current);
    const index = current.pages.findIndex((item) => item.id === page.id);
    if (index >= 0) current.pages[index] = page;
    else current.pages.push(page);
    store.workspaces[slug] = current;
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
export function appendPageVersion(slug: string, pageId: string, version: PageVersion): Promise<void> {
  return write((store) => {
    const versions = (store.pageVersions[slug] ??= {});
    (versions[pageId] ??= []).push(version);
  });
}

export function createWorkspace(workspace: Workspace): Promise<void> {
  return write((store) => {
    if (workspaceIn(store, workspace.slug)) throw new Error("A workspace with that address already exists.");
    store.workspaces[workspace.slug] = normalizeWorkspace(workspace);
    store.order.push(workspace.slug);
    store.removed = store.removed.filter((slug) => slug !== workspace.slug);
    store.lastOpened = workspace.slug;
  });
}

export function deleteWorkspace(slug: string): Promise<void> {
  return write((store) => {
    delete store.workspaces[slug];
    delete store.pageVersions[slug];
    store.order = store.order.filter((item) => item !== slug);
    if (slug === demoWorkspace.slug && !store.removed.includes(slug)) store.removed.push(slug);
    if (store.lastOpened === slug) store.lastOpened = null;
  });
}

/** Put the built-in sample back the way it ships. */
export function resetSample(): Promise<void> {
  return write((store) => {
    delete store.workspaces[demoWorkspace.slug];
    delete store.pageVersions[demoWorkspace.slug];
    store.removed = store.removed.filter((slug) => slug !== demoWorkspace.slug);
    if (!store.order.includes(demoWorkspace.slug)) store.order.unshift(demoWorkspace.slug);
  });
}

export function rememberOpened(slug: string): Promise<void> {
  return write((store) => {
    store.lastOpened = slug;
  });
}

export function importStore(next: unknown): Promise<void> {
  return write((store) => {
    const parsed = next as Partial<StoreV2>;
    if (parsed?.version !== 2 || typeof parsed.workspaces !== "object") throw new Error("That file isn't a Hermione export.");
    store.workspaces = Object.fromEntries(
      Object.entries(parsed.workspaces ?? {}).map(([slug, workspace]) => [slug, normalizeWorkspace(workspace)]),
    );
    store.pageVersions = parsed.pageVersions ?? {};
    store.order = parsed.order ?? Object.keys(store.workspaces);
    store.removed = parsed.removed ?? [];
  });
}

export async function saveAttachmentFile(id: string, data: Uint8Array): Promise<void> {
  await mkdir(attachmentDir, { recursive: true });
  await writeFile(path.join(attachmentDir, id), data);
}

export async function readAttachmentFile(id: string): Promise<Buffer | null> {
  if (!/^[a-zA-Z0-9-]+$/.test(id)) return null;
  try {
    return await readFile(path.join(attachmentDir, id));
  } catch {
    return null;
  }
}

export async function deleteAttachmentFile(id: string): Promise<void> {
  if (!/^[a-zA-Z0-9-]+$/.test(id)) return;
  await rm(path.join(attachmentDir, id), { force: true });
}

export async function listBackups(): Promise<{ name: string; size: number }[]> {
  const names = (await readdir(backupDir).catch(() => [] as string[])).filter((name) => /^workspace-\d{4}-\d{2}-\d{2}\.json$/.test(name));
  const out = [];
  for (const name of names.sort().reverse()) {
    const info = await stat(path.join(backupDir, name)).catch(() => null);
    if (info) out.push({ name, size: info.size });
  }
  return out;
}

/** Make a daily backup the current file. The file as it is now is kept as a backup first. */
export function restoreBackupFile(name: string): Promise<void> {
  if (!/^workspace-\d{4}-\d{2}-\d{2}\.json$/.test(name)) return Promise.reject(new Error("That isn't a backup file."));
  const run = queue.then(async () => {
    const source = path.join(backupDir, name);
    const parsed = (await readJson(source)) as Partial<StoreV2> | null;
    if (!parsed) throw new Error("That backup couldn't be read.");
    try {
      await copyFile(storeFile, path.join(backupDir, `before-restore-${Date.now()}.json`));
    } catch {
      // Nothing to keep yet.
    }
    const temp = `${storeFile}.tmp`;
    await writeFile(temp, JSON.stringify(parsed, null, 2));
    await rename(temp, storeFile);
  });
  queue = run.catch(() => {});
  return run;
}

/** Copy the workspace, history, backups and attachments into `folder` (for moving the data elsewhere). */
export async function copyDataTo(folder: string): Promise<void> {
  const pairs: [string, string][] = [
    [storeFile, path.join(folder, "workspace.json")],
    [undoFile, path.join(folder, "undo.json")],
    [backupDir, path.join(folder, "backups")],
    [attachmentDir, path.join(folder, "attachments")],
  ];
  for (const [from, to] of pairs) {
    // The destination is a folder the person chose, so keep the bundler from tracing it.
    if (await stat(/* turbopackIgnore: true */ from).catch(() => null)) await cp(/* turbopackIgnore: true */ from, /* turbopackIgnore: true */ to, { recursive: true });
  }
}

export const defaultAssistant: AssistantConfig = { provider: "builtin", baseUrl: "http://127.0.0.1:8080", model: "hermione" };

export async function readAssistantConfig(): Promise<AssistantConfig> {
  return { ...defaultAssistant, ...((await readStore()).assistant ?? {}) };
}

export function saveAssistantConfig(config: AssistantConfig): Promise<void> {
  return write((store) => {
    store.assistant = config;
  });
}

export async function readLicense(): Promise<string | null> {
  return (await readStore()).license ?? null;
}

export function saveLicense(key: string | null): Promise<void> {
  return write((store) => {
    store.license = key;
  });
}

/** Downloaded models live beside the workspace, never inside the app. */
export const modelsDir = path.join(dataDir, "models");

import { createLibrary, defaultAssistant, MemoryStore, type Store } from "@hermione/core";
import { BrowserStore } from "@hermione/core/browser";
import { TauriStore } from "@hermione/core/tauri";
import type { Workspace } from "@hermione/domain";

// The same library apps/web uses on Node (packages/core/src/library.ts), here
// on the Rust store inside the desktop app, or on IndexedDB in a browser tab.
// This module stands in for apps/web/lib/local-store.ts, with the same exports.

function pickStore(): Store {
  if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) return new TauriStore();
  if (typeof indexedDB !== "undefined") return new BrowserStore("hermione");
  return new MemoryStore();
}

export const library = createLibrary(pickStore());

export const {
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
  undoDepthFor,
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
  readLicense,
  saveLicense,
} = library;

export { defaultAssistant };
export type { AssistantConfig, PageVersion, Profile, StoreV3, WebConfig } from "@hermione/core";

/** No folder to show: the data lives in the browser or with the Rust side. */
export const dataDir = "";
export const modelsDir = "";
export async function copyDataTo(_folder: string): Promise<void> {
  throw new Error("Moving the data folder isn't in the new app yet.");
}

// ---------------------------------------------------------------- refresh

// Pages read the workspace from this cache. A change reloads it before
// commit() returns, so the next screen (say, a redirect to a new issue) never
// sees the old data. Listeners re-render, the way router.refresh() re-renders
// server pages in Next.js.
const listeners = new Set<() => void>();
const workspaces = new Map<string, Workspace>();

function notify() {
  for (const listener of listeners) listener();
}

/** Read a workspace from the store into the cache. */
export async function loadWorkspace(slug: string): Promise<Workspace | null> {
  const workspace = await readWorkspace(slug);
  if (workspace) workspaces.set(slug, workspace);
  else workspaces.delete(slug);
  return workspace;
}

export function cachedWorkspace(slug: string): Workspace | null {
  return workspaces.get(slug) ?? null;
}

/** Reload every cached workspace, then let pages re-render. */
export async function refreshData() {
  await Promise.all([...workspaces.keys()].map(loadWorkspace));
  notify();
}

export function subscribeData(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

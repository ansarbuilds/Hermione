import { createLibrary, createLive, defaultAssistant, MemoryStore, type Store } from "@hermione/core";
import { BrowserStore } from "@hermione/core/browser";
import { TauriStore } from "@hermione/core/tauri";

// The same library apps/web uses on Node (packages/core/src/library.ts), here
// on the Rust store inside the desktop app, or on IndexedDB in a browser tab.
// This module stands in for apps/web/lib/local-store.ts, with the same exports.

function pickStore(): Store {
  if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) return new TauriStore();
  if (typeof indexedDB !== "undefined") {
    // Ask the browser not to clear this data when space runs low. It may say no; nothing else changes.
    void navigator.storage?.persist?.().catch(() => false);
    return new BrowserStore("hermione");
  }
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
} = library;

export { defaultAssistant };
export type { AssistantConfig, AssistantLogEntry, PageVersion, Profile, StoreV3, WebConfig } from "@hermione/core";

/** No folder to show: the data lives in the browser or with the Rust side. */
export const dataDir = "";
export const modelsDir = "";
export async function copyDataTo(_folder: string): Promise<void> {
  throw new Error("Moving the data folder isn't in the new app yet.");
}

// ---------------------------------------------------------------- live data

// Pages read workspaces from here (packages/core/src/live.ts): what is saved,
// plus changes still saving, so a change shows the moment it is made. When a
// save fails the change rolls back and its error reaches the caller's toast.
// Listeners re-render, the way router.refresh() re-renders server pages.
export const live = createLive(library);

/** Read a workspace from the store into the cache. */
export const loadWorkspace = live.load;
export const cachedWorkspace = live.get;
/** Reload every cached workspace, then let pages re-render. */
export const refreshData = live.refresh;
export const subscribeData = live.subscribe;

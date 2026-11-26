import { createLibrary, defaultAssistant, MemoryStore, type Store } from "@hermione/core";
import { BrowserStore } from "@hermione/core/browser";
import { TauriStore } from "@hermione/core/tauri";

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

// Pages read data when they render. After a change, everything listening
// reads again, the way router.refresh() re-renders server pages in Next.js.
const listeners = new Set<() => void>();
let version = 0;

export function refreshData() {
  version += 1;
  for (const listener of listeners) listener();
}

export function subscribeData(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const dataVersion = () => version;

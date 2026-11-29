import { createLibrary, createLive, currentMember, defaultAssistant, forViewer, MemoryStore, type Store } from "@hermione/core";
import type { Workspace } from "@hermione/domain";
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

// A change shows at once and saves a moment later. Leaving or reloading the
// window in that moment would drop it, so say so first, and mark the page
// while saving (data-saving) so tests and tools can wait for it.
if (typeof window !== "undefined") {
  const mark = () => {
    document.documentElement.dataset.saving = live.saving() ? "busy" : "idle";
  };
  mark();
  live.subscribe(mark);
  window.addEventListener("beforeunload", (event) => {
    if (!live.saving()) return;
    event.preventDefault();
    event.returnValue = "";
  });
}

/** Read a workspace from the store into the cache. */
// Other people's private pages (C35) never reach a view.
// Same input, same object, so pages that compare by identity don't re-render for nothing.
const views = new WeakMap<Workspace, Workspace>();
function viewed<T extends Workspace | null | undefined>(workspace: T): T {
  if (!workspace) return workspace;
  let view = views.get(workspace);
  if (!view) views.set(workspace, (view = forViewer(workspace, currentMember(workspace)?.user.id ?? null)));
  return view as T;
}
export const loadWorkspace = async (slug: string) => viewed(await live.load(slug));
export const cachedWorkspace = (slug: string) => viewed(live.get(slug));
/** Reload every cached workspace, then let pages re-render. */
export const refreshData = live.refresh;
export const subscribeData = live.subscribe;

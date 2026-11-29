import "server-only";
import { cp, stat } from "node:fs/promises";
import path from "node:path";
import { createLibrary } from "@hermione/core";
import { FileStore } from "./file-store";

// The library (packages/core/src/library.ts) on a folder on this machine.

export { defaultAssistant, type AssistantConfig, type AssistantLogEntry, type PageVersion, type Profile, type StoreV3, type WebConfig } from "@hermione/core";

// The desktop app sets HERMIONE_HOME to its own data folder. `pnpm dev` keeps using the repo.
export const dataDir = process.env.HERMIONE_HOME
  ? path.resolve(process.env.HERMIONE_HOME)
  : path.join(process.cwd(), ".hermione");

export const library = createLibrary(new FileStore(dataDir));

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

/** Copy the workspace, history, backups and attachments into `folder` (for moving the data elsewhere). */
export async function copyDataTo(folder: string): Promise<void> {
  const pairs: [string, string][] = [
    [path.join(dataDir, "workspace.json"), path.join(/* turbopackIgnore: true */ folder, "workspace.json")],
    [path.join(dataDir, "undo.json"), path.join(/* turbopackIgnore: true */ folder, "undo.json")],
    [path.join(dataDir, "backups"), path.join(/* turbopackIgnore: true */ folder, "backups")],
    [path.join(dataDir, "attachments"), path.join(/* turbopackIgnore: true */ folder, "attachments")],
  ];
  for (const [from, to] of pairs) {
    // The destination is a folder the person chose, so keep the bundler from tracing it.
    if (await stat(/* turbopackIgnore: true */ from).catch(() => null)) await cp(/* turbopackIgnore: true */ from, /* turbopackIgnore: true */ to, { recursive: true });
  }
}

/** Downloaded models live beside the workspace, never inside the app. */
export const modelsDir = path.join(dataDir, "models");

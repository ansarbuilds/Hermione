import { currentMember, issueTypes } from "@hermione/core";
import { inTauri, tauriCommands } from "@hermione/core/tauri";
import type { IssueType } from "@hermione/domain";
import { attempt } from "@/lib/attempt";
import { backupFileName } from "@/lib/export";
import { commit } from "../commit";
import { exportStore, importStore, readWorkspace, refreshData, restoreBackupFile } from "../data";
import { saveFile } from "../files";

// Stands in for apps/web/app/desktop-actions.ts, with the same exports.

const viaRust = async <T,>(call: () => Promise<T>) => {
  if (!inTauri()) throw new Error("Choosing a folder works in the desktop app.");
  try {
    return await call();
  } catch (error) {
    throw error instanceof Error ? error : new Error(String(error));
  }
};

/** A full backup into ~/Downloads (File → Export in the desktop app). */
export async function exportToDownloads() {
  return attempt(async () => saveFile(backupFileName(), JSON.stringify(await exportStore(), null, 2), "application/json"));
}

/** Keep the data in another folder from the next launch (Rust copies the files). */
export async function moveDataFolder(target: string) {
  return attempt(() => viaRust(() => tauriCommands.dataFolderMove(target)));
}

export async function useDefaultDataFolder() {
  return attempt(() => viaRust(() => tauriCommands.dataFolderDefault()).then(() => undefined));
}

export async function restoreBackup(name: string) {
  return attempt(async () => {
    await restoreBackupFile(name);
    await refreshData();
  });
}

/** Replace everything with an "Everything (JSON)" export. The data as it was is kept as a backup first. */
export async function importEverything(text: string) {
  return attempt(async () => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new Error("That file isn't a Hermione export.");
    }
    await importStore(parsed);
    await refreshData();
  });
}

/** Save a jotted-down issue to the top of a project's backlog, assigned to you. */
export async function captureIssue(slug: string, summary: string, type: IssueType) {
  return attempt(async () => {
    const workspace = await readWorkspace(slug);
    if (!workspace) throw new Error("That project no longer exists.");
    const me = currentMember(workspace);
    if (!summary.trim()) throw new Error("Write what needs doing.");
    const fields = { summary, type: issueTypes.includes(type) ? type : ("task" as const), assigneeId: me?.user.id ?? null };
    return (await commit(slug, { type: "issue.create", fields, placement: "top", via: "quick capture" })).key;
  });
}

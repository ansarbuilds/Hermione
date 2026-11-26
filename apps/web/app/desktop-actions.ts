"use server";

import { mkdir, readdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { revalidatePath } from "next/cache";
import { attempt } from "@/lib/attempt";
import { issueTypes } from "@hermione/core";
import type { IssueType } from "@hermione/domain";
import { commit } from "@/lib/commit";
import { copyDataTo, dataDir, exportStore, importStore, readWorkspace, restoreBackupFile } from "@/lib/local-store";
import { currentMember } from "@/lib/workspace";

/** Write a full backup into ~/Downloads (the desktop window can't download files). */
export async function exportToDownloads() {
  return attempt(async () => {
    const name = `hermione-backup-${new Date().toISOString().slice(0, 10)}.json`;
    const folder = path.join(os.homedir(), "Downloads");
    await mkdir(folder, { recursive: true });
    await writeFile(path.join(folder, name), JSON.stringify(await exportStore(), null, 2));
    return name;
  });
}

/**
 * Keep the workspace in another folder (an iCloud Drive folder, say). Copies
 * the current files there and tells the desktop app to use it from the next launch.
 */
export async function moveDataFolder(target: string) {
  return attempt(async () => {
    const configDir = process.env.HERMIONE_CONFIG_DIR;
    if (!configDir) throw new Error("Choosing a folder works in the desktop app.");
    const folder = path.resolve(target.replace(/^~(?=$|\/)/, os.homedir()));
    if (!path.isAbsolute(folder) || folder === "/") throw new Error("Pick a full folder path.");
    await mkdir(folder, { recursive: true });
    const existing = await readdir(folder).catch(() => [] as string[]);
    if (folder !== path.resolve(dataDir)) {
      if (existing.includes("workspace.json")) {
        // A workspace is already there (from another Mac, say): use it as is.
      } else {
        await copyDataTo(folder);
      }
    }
    await writeFile(path.join(configDir, "location.json"), JSON.stringify({ path: folder }));
    return { folder, reused: existing.includes("workspace.json") };
  });
}

export async function useDefaultDataFolder() {
  return attempt(async () => {
    const configDir = process.env.HERMIONE_CONFIG_DIR;
    if (!configDir) throw new Error("Choosing a folder works in the desktop app.");
    await writeFile(path.join(configDir, "location.json"), "{}");
  });
}

export async function restoreBackup(name: string) {
  return attempt(async () => {
    await restoreBackupFile(name);
    revalidatePath("/", "layout");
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
    revalidatePath("/", "layout");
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

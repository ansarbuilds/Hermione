"use server";

import { cp, mkdir, readdir, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { revalidatePath } from "next/cache";
import { attempt } from "@/lib/attempt";
import { randomUUID } from "node:crypto";
import { can, formatIssueKey, type IssueType } from "@hermione/domain";
import { event } from "@/lib/activity";
import { dataDir, exportStore, mutateWorkspace, readWorkspace, restoreBackupFile } from "@/lib/local-store";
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
        for (const name of ["workspace.json", "undo.json", "backups", "attachments"]) {
          const from = path.join(dataDir, name);
          if (await stat(from).catch(() => null)) await cp(from, path.join(folder, name), { recursive: true });
        }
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


/** Save a jotted-down issue to a project's backlog. */
export async function captureIssue(slug: string, summary: string, type: IssueType) {
  return attempt(async () => {
    const workspace = await readWorkspace(slug);
    if (!workspace) throw new Error("That project no longer exists.");
    const me = currentMember(workspace);
    if (!me || !can(me.membership, "issue.create")) throw new Error("You can't create issues there.");
    const text = summary.trim().slice(0, 255);
    if (!text) throw new Error("Write what needs doing.");
    let key = "";
    await mutateWorkspace(slug, (draft) => {
      const number = Math.max(0, ...draft.issues.map((issue) => issue.number)) + 1;
      const now = new Date().toISOString();
      key = formatIssueKey(draft.project.key, number);
      const todo = [...draft.workflow.statuses].sort((a, b) => a.position - b.position)[0]!;
      draft.issues.push({
        id: randomUUID(),
        number,
        key,
        type: ["epic", "story", "task", "bug", "subtask"].includes(type) ? type : "task",
        summary: text,
        description: "",
        statusId: todo.id,
        priority: "medium",
        reporterId: me.user.id,
        assigneeId: me.user.id,
        parentId: null,
        sprintId: null,
        storyPoints: null,
        rank: Math.min(0, ...draft.issues.map((issue) => issue.rank)) - 10,
        dueOn: null,
        labels: [],
        comments: [],
        createdAt: now,
        updatedAt: now,
        activity: [event(me.user.id, "created", "quick capture")],
        watcherIds: [me.user.id],
      });
    });
    revalidatePath(`/w/${slug}`, "layout");
    return key;
  });
}

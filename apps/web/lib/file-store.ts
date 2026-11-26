import "server-only";
import { mkdir, open, readdir, readFile, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { checkBlobId, checkName, type Store } from "@hermione/core";

/**
 * Documents as JSON files in a folder ("backups/workspace-2026-11-26" is
 * backups/workspace-2026-11-26.json) and attachments in attachments/.
 * A write goes to a temporary file, is flushed to disk, then renamed over the
 * old one, so a crash leaves either the old file or the new one.
 */
export class FileStore implements Store {
  constructor(readonly root: string) {}

  private file(name: string) {
    return path.join(this.root, `${checkName(name)}.json`);
  }

  private blob(id: string) {
    return path.join(this.root, "attachments", checkBlobId(id));
  }

  private async replace(target: string, data: string | Uint8Array) {
    await mkdir(path.dirname(target), { recursive: true });
    const temp = `${target}.tmp`;
    const handle = await open(temp, "w");
    try {
      await handle.writeFile(data);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(temp, target);
    // Flush the folder too, so the rename itself survives a power cut.
    try {
      const dir = await open(path.dirname(target), "r");
      await dir.sync().finally(() => dir.close());
    } catch {
      // Not every file system allows syncing a folder.
    }
  }

  async read(name: string) {
    try {
      return await readFile(this.file(name), "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  }

  write(name: string, text: string) {
    return this.replace(this.file(name), text);
  }

  async remove(name: string) {
    await rm(this.file(name), { force: true });
  }

  async list(prefix: string) {
    const slash = prefix.lastIndexOf("/");
    const folder = slash >= 0 ? prefix.slice(0, slash) : "";
    const names = await readdir(path.join(this.root, folder)).catch(() => [] as string[]);
    return names
      .filter((name) => name.endsWith(".json"))
      .map((name) => (folder ? `${folder}/` : "") + name.slice(0, -5))
      .filter((name) => name.startsWith(prefix))
      .sort();
  }

  async size(name: string) {
    return (await stat(this.file(name)).catch(() => null))?.size ?? null;
  }

  async readBlob(id: string) {
    try {
      return new Uint8Array(await readFile(this.blob(id)));
    } catch {
      return null;
    }
  }

  writeBlob(id: string, data: Uint8Array) {
    return this.replace(this.blob(id), data);
  }

  async removeBlob(id: string) {
    await rm(this.blob(id), { force: true });
  }
}

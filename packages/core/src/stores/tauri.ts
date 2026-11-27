import { checkBlobId, checkName, type Store } from "../store";
import type { AssistantNet } from "../assistant/net";
import { commands as generated } from "./tauri-bindings";

// The desktop and mobile apps keep data on the Rust side
// (crates/hermione-store: atomic writes, fsync, daily backups, one writer at
// a time). This adapter only forwards calls, through bindings generated from
// the Rust commands (apps/desktop/src-tauri/src/store_commands.rs), so a
// renamed command or argument is a type error here.

export type TauriCommands = Pick<
  typeof generated,
  "storeRead" | "storeWrite" | "storeRemove" | "storeList" | "storeSize" | "storeReadBlob" | "storeWriteBlob" | "storeRemoveBlob" | "syncFetchAttachment"
>;

export class TauriStore implements Store {
  /** `commands` defaults to the real ones; tests pass fakes. */
  constructor(private commands: TauriCommands = generated) {}

  read(name: string) {
    return this.commands.storeRead(checkName(name));
  }
  async write(name: string, text: string) {
    await this.commands.storeWrite(checkName(name), text);
  }
  async remove(name: string) {
    await this.commands.storeRemove(checkName(name));
  }
  list(prefix: string) {
    return this.commands.storeList(prefix);
  }
  size(name: string) {
    return this.commands.storeSize(checkName(name));
  }
  async readBlob(id: string) {
    const data = (await this.commands.storeReadBlob(checkBlobId(id))) ?? (await this.fetchSynced(id));
    return data ? Uint8Array.from(data) : null;
  }
  /** A file another device added: fetched from the sync server when opened, then kept here. */
  private async fetchSynced(id: string) {
    try {
      return await this.commands.syncFetchAttachment(id);
    } catch {
      // Sync off or out of reach: the file just isn't here.
      return null;
    }
  }
  async writeBlob(id: string, data: Uint8Array) {
    await this.commands.storeWriteBlob(checkBlobId(id), [...data]);
  }
  async removeBlob(id: string) {
    await this.commands.storeRemoveBlob(checkBlobId(id));
  }
}

// ---------------------------------------------------------------- network

/** Rust answers a failed command with a plain sentence; make it an Error like fetch's. */
async function viaRust<T>(call: Promise<T>): Promise<T> {
  try {
    return await call;
  } catch (error) {
    throw error instanceof Error ? error : new Error(String(error));
  }
}

/**
 * The assistant's network inside the desktop and mobile apps: model, search
 * and page requests go through Rust (apps/desktop/src-tauri/src/net_commands.rs),
 * which checks each one, so the webview needs no network access of its own.
 */
export const tauriNet: AssistantNet = {
  model: (baseUrl, path, body, timeoutMs) => viaRust(generated.netModel(baseUrl, path, body, timeoutMs)),
  search: (config, query) => viaRust(generated.netSearch({ engine: config.engine, searxngUrl: config.searxngUrl, braveKey: config.braveKey }, query)),
  page: (url) => viaRust(generated.netPage(url)),
};

/** True inside the Tauri app (desktop or mobile). */
export const inTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

// ---------------------------------------------------------------- licences and models

/** Every generated command, for the desktop app's model manager (apps/app/src/models.ts). */
export { generated as tauriCommands };

/** Licence signatures checked in Rust, against the keys compiled into the app (src-tauri/src/models.rs). */
export const tauriVerify = (body: string, signature: string) => viaRust(generated.licenceVerify(body, signature));

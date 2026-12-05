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

/** True inside the Tauri app (desktop or mobile). */
export const inTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/** True inside the iPad or iPhone Tauri app. */
export const isIosTauri = () =>
  inTauri() &&
  typeof navigator !== "undefined" &&
  (/iPad|iPhone|iPod/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/i.test(navigator.userAgent)));

async function foundationModelRequest(path: "/v1/models" | "/v1/chat/completions", body: string | null): Promise<string> {
  if (path === "/v1/models") {
    return JSON.stringify({ object: "list", data: [{ id: "apple-foundation", object: "model" }] });
  }
  let system = "You are Hermione, a concise offline project assistant.";
  let prompt = body ?? "";
  if (body) {
    try {
      const parsed = JSON.parse(body) as {
        messages?: { role?: string; content?: unknown }[];
        tools?: unknown[];
      };
      if (Array.isArray(parsed.messages)) {
        const sysParts: string[] = [];
        const convoParts: string[] = [];
        for (const msg of parsed.messages) {
          const text = typeof msg.content === "string" ? msg.content : JSON.stringify(msg.content ?? "");
          if (msg.role === "system") sysParts.push(text);
          else convoParts.push(`${(msg.role ?? "user").toUpperCase()}: ${text}`);
        }
        if (sysParts.length) system = sysParts.join("\n\n");
        if (Array.isArray(parsed.tools) && parsed.tools.length > 0) {
          system += `\n\nAvailable tools JSON schema: ${JSON.stringify(parsed.tools)}`;
        }
        prompt = convoParts.join("\n\n");
      }
    } catch {
      // Keep raw body as prompt.
    }
  }
  const res = await viaRust(generated.iosFoundationComplete(system, prompt));
  if (!res.ok) {
    throw new Error(res.error ?? "Apple on-device model is unavailable on this device.");
  }
  return JSON.stringify({
    choices: [{ index: 0, message: { role: "assistant", content: res.reply ?? "" }, finish_reason: "stop" }],
  });
}

/**
 * The assistant's network inside the desktop and mobile apps: model, search
 * and page requests go through Rust (apps/desktop/src-tauri/src/net_commands.rs),
 * which checks each one, so the webview needs no network access of its own.
 * On iPad/iPhone, local default endpoints route to Apple's on-device FoundationModels.
 */
export const tauriNet: AssistantNet = {
  model: (baseUrl, path, body, timeoutMs) => {
    const useFoundation =
      baseUrl.startsWith("apple://") ||
      (isIosTauri() && /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/i.test(baseUrl));
    if (useFoundation) return foundationModelRequest(path, body);
    return viaRust(generated.netModel(baseUrl, path, body, timeoutMs));
  },
  search: (config, query) => viaRust(generated.netSearch({ engine: config.engine, searxngUrl: config.searxngUrl, braveKey: config.braveKey }, query)),
  page: (url) => viaRust(generated.netPage(url)),
};

// ---------------------------------------------------------------- licences and models

/** Every generated command, for the desktop app's model manager (apps/app/src/models.ts). */
export { generated as tauriCommands };
export type { FoundationModelResult, IapProduct, IapStatus, SharedCaptureItem, WidgetSnapshotInput } from "./tauri-bindings";

/** Licence signatures checked in Rust, against the keys compiled into the app (src-tauri/src/models.rs). */
export const tauriVerify = (body: string, signature: string) => viaRust(generated.licenceVerify(body, signature));

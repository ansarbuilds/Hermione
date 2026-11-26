// Where Hermione's data lives, behind one small interface.
//
// The app saves named text documents ("workspace", "undo", backups) and
// binary attachments. Each platform supplies an adapter: a folder on disk
// (Node, apps/web/lib/file-store.ts), IndexedDB in a browser
// (stores/browser.ts), the Rust side of the desktop and mobile apps
// (stores/tauri.ts), or memory for tests (below).

export interface Store {
  /** A document's text, or null when it was never written. */
  read(name: string): Promise<string | null>;
  /** Replace a document in one step: a reader sees the old text or the new, never half. */
  write(name: string, text: string): Promise<void>;
  remove(name: string): Promise<void>;
  /** Names of documents that start with `prefix`, sorted. */
  list(prefix: string): Promise<string[]>;
  /** A document's size in bytes, or null when it doesn't exist. */
  size(name: string): Promise<number | null>;
  readBlob(id: string): Promise<Uint8Array | null>;
  writeBlob(id: string, data: Uint8Array): Promise<void>;
  removeBlob(id: string): Promise<void>;
}

/** Names may hold letters, digits, dots, dashes and underscores, with "/" between parts. */
export function checkName(name: string): string {
  if (!/^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/.test(name) || name.split("/").some((part) => part === "." || part === "..")) {
    throw new Error(`Not a valid document name: ${name}`);
  }
  return name;
}

export function checkBlobId(id: string): string {
  if (!/^[A-Za-z0-9-]+$/.test(id)) throw new Error(`Not a valid attachment id: ${id}`);
  return id;
}

/** Everything in memory: for tests, and for trying the app without saving. */
export class MemoryStore implements Store {
  private docs = new Map<string, string>();
  private blobs = new Map<string, Uint8Array>();

  async read(name: string) {
    return this.docs.get(checkName(name)) ?? null;
  }
  async write(name: string, text: string) {
    this.docs.set(checkName(name), text);
  }
  async remove(name: string) {
    this.docs.delete(checkName(name));
  }
  async list(prefix: string) {
    return [...this.docs.keys()].filter((name) => name.startsWith(prefix)).sort();
  }
  async size(name: string) {
    const text = this.docs.get(checkName(name));
    return text === undefined ? null : new TextEncoder().encode(text).length;
  }
  async readBlob(id: string) {
    const data = this.blobs.get(checkBlobId(id));
    return data ? data.slice() : null;
  }
  async writeBlob(id: string, data: Uint8Array) {
    this.blobs.set(checkBlobId(id), data.slice());
  }
  async removeBlob(id: string) {
    this.blobs.delete(checkBlobId(id));
  }
}

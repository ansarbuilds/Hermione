import { checkBlobId, checkName, type Store } from "../store";

// IndexedDB in a browser tab, for the browser version used in development
// and demos. One database, two object stores: documents and blobs.

const docs = "docs";
const blobs = "blobs";

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export class BrowserStore implements Store {
  private db: Promise<IDBDatabase>;

  constructor(name = "hermione", factory: IDBFactory = indexedDB) {
    this.db = new Promise((resolve, reject) => {
      const open = factory.open(name, 1);
      open.onupgradeneeded = () => {
        open.result.createObjectStore(docs);
        open.result.createObjectStore(blobs);
      };
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
  }

  private async run<T>(table: string, mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = await this.db;
    const tx = db.transaction(table, mode);
    const result = await request(fn(tx.objectStore(table)));
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    return result;
  }

  async read(name: string) {
    const text = await this.run<string | undefined>(docs, "readonly", (s) => s.get(checkName(name)));
    return text ?? null;
  }
  async write(name: string, text: string) {
    await this.run(docs, "readwrite", (s) => s.put(text, checkName(name)));
  }
  async remove(name: string) {
    await this.run(docs, "readwrite", (s) => s.delete(checkName(name)));
  }
  async list(prefix: string) {
    const keys = await this.run(docs, "readonly", (s) => s.getAllKeys());
    return keys.map(String).filter((name) => name.startsWith(prefix)).sort();
  }
  async size(name: string) {
    const text = await this.read(name);
    return text === null ? null : new TextEncoder().encode(text).length;
  }
  async readBlob(id: string) {
    const data = await this.run<ArrayBuffer | undefined>(blobs, "readonly", (s) => s.get(checkBlobId(id)));
    return data ? new Uint8Array(data) : null;
  }
  async writeBlob(id: string, data: Uint8Array) {
    const copy = data.slice().buffer;
    await this.run(blobs, "readwrite", (s) => s.put(copy, checkBlobId(id)));
  }
  async removeBlob(id: string) {
    await this.run(blobs, "readwrite", (s) => s.delete(checkBlobId(id)));
  }
}

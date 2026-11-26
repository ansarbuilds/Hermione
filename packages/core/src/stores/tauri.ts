import { checkBlobId, checkName, type Store } from "../store";

// The desktop and mobile apps keep data on the Rust side, which writes
// atomically, fsyncs and keeps backups (B6 in docs/plan.md). This adapter
// only forwards calls. `invoke` is Tauri's (from @tauri-apps/api/core),
// passed in so this package doesn't depend on Tauri.
//
// Commands the Rust side provides, and their arguments:
//   store_read { name } -> string | null
//   store_write { name, text }
//   store_remove { name }
//   store_list { prefix } -> string[]
//   store_size { name } -> number | null
//   store_read_blob { id } -> number[] | null
//   store_write_blob { id, data: number[] }
//   store_remove_blob { id }

export type Invoke = <T>(command: string, args?: Record<string, unknown>) => Promise<T>;

export class TauriStore implements Store {
  constructor(private invoke: Invoke) {}

  read(name: string) {
    return this.invoke<string | null>("store_read", { name: checkName(name) });
  }
  async write(name: string, text: string) {
    await this.invoke("store_write", { name: checkName(name), text });
  }
  async remove(name: string) {
    await this.invoke("store_remove", { name: checkName(name) });
  }
  list(prefix: string) {
    return this.invoke<string[]>("store_list", { prefix });
  }
  size(name: string) {
    return this.invoke<number | null>("store_size", { name: checkName(name) });
  }
  async readBlob(id: string) {
    const data = await this.invoke<number[] | null>("store_read_blob", { id: checkBlobId(id) });
    return data ? Uint8Array.from(data) : null;
  }
  async writeBlob(id: string, data: Uint8Array) {
    await this.invoke("store_write_blob", { id: checkBlobId(id), data: [...data] });
  }
  async removeBlob(id: string) {
    await this.invoke("store_remove_blob", { id: checkBlobId(id) });
  }
}

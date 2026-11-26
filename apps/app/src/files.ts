import { inTauri, tauriCommands } from "@hermione/core/tauri";

/**
 * Give the person a file. A browser tab downloads it; the desktop window
 * can't, so Rust saves it into ~/Downloads (and can open it). Returns the
 * name it was saved under.
 */
export async function saveFile(name: string, data: string | Uint8Array, type: string, open = false): Promise<string> {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  if (inTauri()) {
    try {
      return await tauriCommands.saveDownload(name, [...bytes], open);
    } catch (error) {
      throw error instanceof Error ? error : new Error(String(error));
    }
  }
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
  const link = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return name;
}

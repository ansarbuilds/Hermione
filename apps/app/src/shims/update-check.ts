import { inTauri, tauriCommands } from "@hermione/core/tauri";
import type { UpdateInfo } from "@/lib/update-check";

// Stands in for apps/web/lib/update-check.ts: Rust asks GitHub.

export type { UpdateInfo };

export async function updateInfo(): Promise<UpdateInfo> {
  if (!inTauri()) return { available: false, current: "", latest: null, url: null, reason: "Updates come with the desktop app." };
  const info = await tauriCommands.updateInfo();
  return { ...info, latest: info.latest ?? null, url: info.url ?? null };
}

import { inTauri, tauriCommands } from "@hermione/core/tauri";

// Stands in for apps/web/lib/diagnostics.ts. In the desktop app Rust keeps
// the log (data folder/logs/hermione.log, home folder and licence keys
// removed); a browser tab has only the console.

export const logFile = "logs/hermione.log";

export function scrub(text: string): string {
  return text.replace(/HERMIONE-[\w-]+\.[\w-]+/g, "HERMIONE-…");
}

export async function log(level: "error" | "info", where: string, message: string) {
  if (!inTauri()) return void (level === "error" ? console.error : console.info)(`[${where}] ${scrub(message)}`);
  await tauriCommands.logAppend(level, where, scrub(message)).catch(() => undefined);
}

export function logError(where: string, error: unknown) {
  const message = error instanceof Error ? `${error.name}: ${error.message}${error.stack ? ` | ${error.stack.split("\n").slice(1, 4).map((s) => s.trim()).join(" | ")}` : ""}` : String(error);
  return log("error", where, message);
}

export async function recentLog(lines = 80): Promise<string[]> {
  return inTauri() ? tauriCommands.logRecent(lines).catch(() => []) : [];
}

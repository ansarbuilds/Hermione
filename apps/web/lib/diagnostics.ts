import "server-only";
import { appendFile, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { dataDir } from "./local-store";

/** Hermione's own log: errors and a few lifecycle events. Never project content. */
export const logFile = path.join(dataDir, "logs", "hermione.log");
const maxBytes = 512 * 1024;

async function trim() {
  try {
    const info = await stat(/* turbopackIgnore: true */ logFile);
    if (info.size <= maxBytes) return;
    const text = await readFile(/* turbopackIgnore: true */ logFile, "utf8");
    const keep = text.slice(-Math.floor(maxBytes / 2));
    await writeFile(/* turbopackIgnore: true */ logFile, keep.slice(keep.indexOf("\n") + 1));
  } catch {}
}

/** Replace anything that looks like a home folder path, so logs are safe to share. */
export function scrub(text: string): string {
  const home = os.homedir();
  return (home ? text.split(home).join("~") : text).replace(/HERMIONE-[\w-]+\.[\w-]+/g, "HERMIONE-…");
}

export async function log(level: "error" | "info", where: string, message: string) {
  try {
    await mkdir(path.dirname(logFile), { recursive: true });
    const line = `${new Date().toISOString()} ${level.toUpperCase()} [${where}] ${scrub(message).replace(/\s+/g, " ").slice(0, 600)}\n`;
    await appendFile(/* turbopackIgnore: true */ logFile, line);
    await trim();
  } catch {}
}

export function logError(where: string, error: unknown) {
  const message = error instanceof Error ? `${error.name}: ${error.message}${error.stack ? ` | ${error.stack.split("\n").slice(1, 4).map((s) => s.trim()).join(" | ")}` : ""}` : String(error);
  return log("error", where, message);
}

export async function recentLog(lines = 80): Promise<string[]> {
  try {
    const text = await readFile(/* turbopackIgnore: true */ logFile, "utf8");
    return text.trim().split("\n").filter(Boolean).slice(-lines);
  } catch {
    return [];
  }
}

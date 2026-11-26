"use server";

import { statfs } from "node:fs/promises";
import os from "node:os";
import { attempt } from "@/lib/attempt";
import { recentLog, scrub } from "@/lib/diagnostics";
import { dataDir, exportStore, readAssistantConfig } from "@/lib/local-store";
import { findRuntime } from "@/lib/models";
import { planStatus } from "./plan-actions";

/**
 * A plain-text report to paste into a bug report. Counts and settings only:
 * no issue titles, page text, names, emails or licence keys.
 */
export async function diagnostics() {
  return attempt(async () => {
    const [store, assistant, plan, log] = await Promise.all([exportStore(), readAssistantConfig(), planStatus(), recentLog()]);
    const workspaces = Object.values(store.workspaces);
    let freeGb = "unknown";
    try {
      const disk = await statfs(/* turbopackIgnore: true */ dataDir);
      freeGb = `${((disk.bavail * disk.bsize) / 1e9).toFixed(1)} GB`;
    } catch {}
    const runtime = findRuntime();
    const lines = [
      "Hermione diagnostics",
      `Generated: ${new Date().toISOString()}`,
      "",
      `Version: ${process.env.HERMIONE_VERSION ?? "development build"}`,
      `System: ${os.type()} ${os.release()} ${os.arch()}, ${os.cpus()[0]?.model ?? "unknown CPU"}, ${Math.round(os.totalmem() / 1024 ** 3)} GB memory`,
      `Node: ${process.version}`,
      `Data folder: ${scrub(dataDir)} (free: ${freeGb})`,
      `Store: version ${store.version}, revision ${store.revision}`,
      `Projects: ${workspaces.length} · issues ${workspaces.reduce((n, w) => n + Object.keys(w.issues).length, 0)} · pages ${workspaces.reduce((n, w) => n + Object.keys(w.pages).length, 0)} · sprints ${workspaces.reduce((n, w) => n + Object.keys(w.sprints).length, 0)}`,
      `Plan: ${plan.plan} (${plan.kind ?? "none"}, ${plan.state})`,
      `Assistant: ${assistant.provider}${assistant.provider === "hermione" ? ` · model ${assistant.hermioneModel ?? "default"}` : ""} · web ${assistant.web?.enabled ? assistant.web.engine : "off"}`,
      `Model runtime: ${runtime ? runtime.source : "not found"}`,
      "",
      `Recent log (${log.length} lines):`,
      ...(log.length ? log : ["(empty)"]),
    ];
    return lines.join("\n");
  });
}

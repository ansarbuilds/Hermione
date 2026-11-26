import { inTauri, tauriCommands } from "@hermione/core/tauri";
import { attempt } from "@/lib/attempt";
import { exportStore, readAssistantConfig } from "../data";
import { recentLog } from "./diagnostics";
import { planStatus } from "./plan-actions";

// Stands in for apps/web/app/diagnostics-actions.ts.

/**
 * A plain-text report to paste into a bug report. Counts and settings only:
 * no issue titles, page text, names, emails or licence keys.
 */
export async function diagnostics() {
  return attempt(async () => {
    const [store, assistant, plan, log] = await Promise.all([exportStore(), readAssistantConfig(), planStatus(), recentLog()]);
    const workspaces = Object.values(store.workspaces);
    const system = inTauri() ? await tauriCommands.systemInfo() : null;
    const lines = [
      "Hermione diagnostics",
      `Generated: ${new Date().toISOString()}`,
      "",
      `Version: ${system?.version ?? "browser build"}`,
      `System: ${system?.system ?? navigator.userAgent}`,
      system ? `Data folder: ${system.dataFolder} (free: ${system.freeDisk})` : "Data: this browser's storage",
      `Store: version ${store.version}, revision ${store.revision}`,
      `Projects: ${workspaces.length} · issues ${workspaces.reduce((n, w) => n + Object.keys(w.issues).length, 0)} · pages ${workspaces.reduce((n, w) => n + Object.keys(w.pages).length, 0)} · sprints ${workspaces.reduce((n, w) => n + Object.keys(w.sprints).length, 0)}`,
      `Plan: ${plan.plan} (${plan.kind ?? "none"}, ${plan.state})`,
      `Assistant: ${assistant.provider}${assistant.provider === "hermione" ? ` · model ${assistant.hermioneModel ?? "default"}` : ""} · web ${assistant.web?.enabled ? assistant.web.engine : "off"}`,
      `Model runtime: ${system?.runtime ?? "desktop app only"}`,
      "",
      `Recent log (${log.length} lines):`,
      ...(log.length ? log : ["(empty)"]),
    ];
    return lines.join("\n");
  });
}

import { inTauri, tauriCommands as commands } from "@hermione/core/tauri";
import type { ModelEntry, ModelsView } from "@/lib/models";

// Stands in for apps/web/lib/models.ts, with the same exports. Inside the
// desktop app the model list, downloads and llama-server live in Rust
// (apps/desktop/src-tauri/src/models.rs). A browser tab can't run a model, so
// there it says where Hermione AI runs.

export type { ModelEntry, ModelsView };

const desktopOnly = "Hermione AI runs on your Mac, in the Hermione desktop app.";

/** Rust answers a failed command with a plain sentence; make it an Error. */
async function rust<T>(call: () => Promise<T>): Promise<T> {
  if (!inTauri()) throw new Error(desktopOnly);
  try {
    return await call();
  } catch (error) {
    throw error instanceof Error ? error : new Error(String(error));
  }
}

const browserView: ModelsView = {
  models: [],
  source: "built-in",
  memoryGb: 0,
  freeDiskGb: null,
  runtime: null,
  server: { running: false, modelId: null, memoryMb: null },
  unavailable: desktopOnly,
};

export async function modelsView(refresh = false): Promise<ModelsView> {
  if (!inTauri()) return browserView;
  const view = await rust(() => commands.modelsView(refresh));
  // f64s arrive as numbers; the generated type allows null for NaN, which Rust never sends.
  return view as ModelsView;
}

/** Reload the published list (the Node version's `catalog(true)`). */
export async function catalog(force = false) {
  const view = await modelsView(force);
  return { models: view.models.map((entry) => entry.model), source: view.source };
}

export const startDownload = (id: string) => rust(() => commands.modelDownload(id)).then(() => undefined);
export const pauseDownload = (id: string) => rust(() => commands.modelPause(id));
export const cancelDownload = (id: string) => rust(() => commands.modelCancel(id)).then(() => undefined);
export const removeModel = (id: string) => rust(() => commands.modelRemove(id)).then(() => undefined);
export const ensureServer = (id?: string) => rust(() => commands.modelStart(id ?? null));

export function stopServer() {
  if (inTauri()) void commands.modelStop().catch(() => undefined);
}

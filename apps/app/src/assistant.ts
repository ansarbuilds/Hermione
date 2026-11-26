import { fetchNet, type AssistantIO, type AssistantNet } from "@hermione/core/assistant";
import { inTauri, tauriNet } from "@hermione/core/tauri";
import { live } from "./data";

// Stands in for apps/web/lib/assistant.ts. The assistant reads and saves
// through the live data, so what it does shows at once, and reaches models
// and the web through Rust in the desktop app (fetch in a browser tab).

export const assistantIO: AssistantIO = {
  read: (slug) => live.load(slug),
  commit: live.commit,
  commitAll: live.commitAll,
};

export const assistantNet: AssistantNet = inTauri() ? tauriNet : fetchNet;

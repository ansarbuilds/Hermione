import type { Workspace } from "@hermione/domain";
import { spotlightItems } from "@hermione/core";
import { inTauri, tauriCommands } from "@hermione/core/tauri";
import { useEffect } from "react";
import { spotlightOn } from "@/lib/spotlight";
import { listWorkspaces, readWorkspace } from "./data";

/**
 * Keep Spotlight up to date (C15): 15 seconds after launch, then whenever the
 * data changed, checked every two minutes. Desktop main window only, and only
 * while "Show in Spotlight" is on (Settings → Privacy).
 */
export function useSpotlight() {
  useEffect(() => {
    if (!inTauri() || location.pathname.startsWith("/capture")) return;
    let last = "";
    async function sync() {
      if (!spotlightOn()) {
        if (last !== "off") await tauriCommands.spotlightClear();
        last = "off";
        return;
      }
      const workspaces = (await Promise.all((await listWorkspaces()).map((item) => readWorkspace(item.slug)))).filter((item): item is Workspace => Boolean(item));
      const items = spotlightItems(workspaces);
      const fingerprint = JSON.stringify(items);
      if (fingerprint === last) return;
      last = fingerprint;
      await tauriCommands.spotlightIndex(items);
    }
    const run = () => void sync().catch(() => undefined);
    const first = window.setTimeout(run, 15_000);
    const every = window.setInterval(run, 2 * 60_000);
    window.addEventListener("hermione:spotlight", run);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(every);
      window.removeEventListener("hermione:spotlight", run);
    };
  }, []);
}

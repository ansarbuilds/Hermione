import type { Workspace } from "@hermione/domain";
import { inTauri, tauriCommands } from "@hermione/core/tauri";
import { useEffect } from "react";
import { dueItems } from "@/lib/due";
import { listWorkspaces, readWorkspace } from "./data";

/**
 * Remind about work due today or late: 20 seconds after launch, then hourly.
 * The page finds what's due (the shared code reads the data); Rust shows each
 * notification once per issue per day. Desktop main window only.
 */
export function useDueReminders() {
  useEffect(() => {
    if (!inTauri() || location.pathname.startsWith("/capture")) return;
    async function check() {
      const workspaces = (await Promise.all((await listWorkspaces()).map((item) => readWorkspace(item.slug)))).filter((item): item is Workspace => Boolean(item));
      const items = dueItems(workspaces);
      if (items.length) await tauriCommands.remindDue(items);
    }
    const run = () => void check().catch(() => undefined);
    const first = window.setTimeout(run, 20_000);
    const hourly = window.setInterval(run, 60 * 60_000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(hourly);
    };
  }, []);
}

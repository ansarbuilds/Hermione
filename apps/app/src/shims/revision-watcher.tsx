import { useEffect, useRef } from "react";
import { readRevision, refreshData } from "../data";

/**
 * The Vite app's version of components/revision-watcher.tsx: reads the saved
 * revision from the library instead of asking the Node server, so changes made
 * in another tab or window show up here.
 */
export function RevisionWatcher({ revision }: { revision: number }) {
  const known = useRef(revision);

  useEffect(() => {
    known.current = Math.max(known.current, revision);
  }, [revision]);

  useEffect(() => {
    let stopped = false;
    async function check() {
      if (stopped || document.hidden) return;
      const latest = await readRevision().catch(() => known.current);
      if (latest > known.current) {
        known.current = latest;
        refreshData();
      }
    }
    const timer = window.setInterval(check, 4000);
    const onFocus = () => void check();
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, []);

  return null;
}

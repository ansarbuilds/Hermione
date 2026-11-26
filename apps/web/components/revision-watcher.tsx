"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

/**
 * Keeps a window in step when another window (or the quick-capture panel)
 * saves: the page re-reads its data whenever the store's revision moves on.
 * Typing and open menus are left alone because a refresh keeps client state.
 */
export function RevisionWatcher({ revision }: { revision: number }) {
  const router = useRouter();
  const known = useRef(revision);

  useEffect(() => {
    known.current = Math.max(known.current, revision);
  }, [revision]);

  useEffect(() => {
    let stopped = false;
    async function check() {
      if (stopped || document.hidden) return;
      try {
        const response = await fetch("/api/revision", { cache: "no-store" });
        const { revision: latest } = (await response.json()) as { revision: number };
        if (latest > known.current) {
          known.current = latest;
          router.refresh();
        }
      } catch {
        // The server may be restarting; try again on the next tick.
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
  }, [router]);

  return null;
}

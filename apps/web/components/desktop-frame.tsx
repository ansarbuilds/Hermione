"use client";

import { keyCaps, keyText, useApple } from "@/lib/platform";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { exportToDownloads } from "@/app/desktop-actions";
import { undoLast } from "@/app/w/[workspace]/settings/actions";
import { updateInfo } from "@/lib/update-check";
import { Icon } from "./icons";
import { toast } from "./toaster";

declare global {
  interface Window {
    hermione?: { run: (command: string) => void };
  }
}

/**
 * The draggable title strip, back and forward buttons, and the bridge the
 * native menu calls into (window.hermione.run). Desktop app only.
 */
export function DesktopFrame() {
  const [desktop, setDesktop] = useState(false);
  const router = useRouter();
  const pathname = usePathname();
  const apple = useApple();

  useEffect(() => {
    if (navigator.userAgent.includes("Tauri")) {
      document.documentElement.classList.add("desktop");
      setDesktop(true);
    }
  }, []);

  useEffect(() => {
    const slug = /^\/w\/([^/]+)/.exec(pathname)?.[1] ?? null;
    const go = (path: string) => router.push(slug ? `/w/${slug}${path ? `/${path}` : ""}` : "/app");
    window.hermione = {
      run(command) {
        if (command.startsWith("go:")) return go(command.slice(3));
        // A Spotlight result (C15): a full app path, checked by Rust and again here.
        if (command.startsWith("open:")) {
          const path = command.slice(5);
          if (/^\/w\/[a-z0-9-]+\/(issues|pages)\/[A-Za-z0-9-]+$/.test(path)) router.push(path);
          return;
        }
        if (command.startsWith("toast:")) return void toast(command.slice(6));
        if (command.startsWith("update-ready:")) {
          return void toast({
            message: `Hermione ${command.slice(13)} is installed. Restart to start using it.`,
            tone: "success",
            duration: 60000,
            // The Mac app catches this address and restarts (your work is already saved).
            action: { label: "Restart now", run: () => (location.href = "/__hermione/restart") },
          });
        }
        switch (command) {
          case "settings":
            return go("settings");
          case "new-issue":
            return go("issues/new");
          case "new-page":
            return go("pages/new");
          case "new-project":
            return router.push("/new");
          case "palette":
            return void window.dispatchEvent(new Event("hermione:palette"));
          case "sidebar":
            return void window.dispatchEvent(new Event("hermione:toggle-sidebar"));
          case "shortcuts":
            return void window.dispatchEvent(new Event("hermione:shortcuts"));
          case "back":
            return history.back();
          case "forward":
            return history.forward();
          case "refresh":
            return router.refresh();
          case "app-undo":
            if (slug) {
              void undoLast(slug, "undo").then((result) => {
                toast(result.ok ? "Undid the last change." : result.error);
                router.refresh();
              });
            }
            return;
          case "export":
            void exportToDownloads().then((result) => toast(result.ok ? { message: `Saved ${result.value} to Downloads.`, tone: "success" } : { message: result.error, tone: "error" }));
            return;
          case "updates":
            void updateInfo()
              .then((info) => {
                if (info.available && info.url) {
                  toast({ message: `Hermione ${info.latest} is available (you have ${info.current}).`, duration: 12000, action: { label: "Get it", run: () => (location.href = info.url!) } });
                } else {
                  toast(info.reason ?? `You have the latest version (${info.current}).`);
                }
              })
              .catch(() => toast({ message: "Couldn't check for updates. Are you online?", tone: "error" }));
            return;
        }
      },
    };
  }, [pathname, router]);

  return (
    <div className="desktop-drag" data-tauri-drag-region>
      {desktop ? (
        <span className="desktop-nav">
          <button type="button" aria-label="Back" title={keyText("Back (⌘[)", apple)} onClick={() => history.back()}>
            <Icon name="chevron-right" size={16} style={{ transform: "rotate(180deg)" }} />
          </button>
          <button type="button" aria-label="Forward" title={keyText("Forward (⌘])", apple)} onClick={() => history.forward()}>
            <Icon name="chevron-right" size={16} />
          </button>
        </span>
      ) : null}
    </div>
  );
}

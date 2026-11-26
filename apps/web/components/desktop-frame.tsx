"use client";

import { useEffect, useState } from "react";
import { Icon } from "./icons";

/** The draggable title strip, plus back and forward buttons, in the desktop app only. */
export function DesktopFrame() {
  const [desktop, setDesktop] = useState(false);
  useEffect(() => {
    if (navigator.userAgent.includes("Tauri")) {
      document.documentElement.classList.add("desktop");
      setDesktop(true);
    }
  }, []);

  return (
    <div className="desktop-drag" data-tauri-drag-region>
      {desktop ? (
        <span className="desktop-nav">
          <button type="button" aria-label="Back" title="Back (⌘[)" onClick={() => history.back()}>
            <Icon name="chevron-right" size={16} style={{ transform: "rotate(180deg)" }} />
          </button>
          <button type="button" aria-label="Forward" title="Forward (⌘])" onClick={() => history.forward()}>
            <Icon name="chevron-right" size={16} />
          </button>
        </span>
      ) : null}
    </div>
  );
}

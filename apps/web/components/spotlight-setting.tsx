"use client";

import { inTauri } from "@hermione/core/tauri";
import { useEffect, useState } from "react";
import { setSpotlight, spotlightOn } from "@/lib/spotlight";

/** Settings → Privacy: issues and pages in macOS Spotlight (C15). Desktop app only. */
export function SpotlightSetting() {
  const [state, setState] = useState<{ desktop: boolean; on: boolean }>({ desktop: false, on: true });
  useEffect(() => setState({ desktop: inTauri(), on: spotlightOn() }), []);
  if (!state.desktop) return null;
  return (
    <label className="check spotlight-setting">
      <input
        type="checkbox"
        checked={state.on}
        onChange={(event) => {
          setSpotlight(event.target.checked);
          setState({ ...state, on: event.target.checked });
        }}
      />
      <span>
        <strong>Show issues and pages in Spotlight</strong>
        <span className="muted"> Search them from anywhere on your Mac. The index stays on this Mac.</span>
      </span>
    </label>
  );
}

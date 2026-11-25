"use client";

import { useEffect } from "react";

export function DesktopFrame() {
  useEffect(() => {
    if (navigator.userAgent.includes("Tauri")) document.documentElement.classList.add("desktop");
  }, []);

  return <div className="desktop-drag" data-tauri-drag-region />;
}

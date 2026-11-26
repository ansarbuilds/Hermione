"use client";

import { Icon } from "./icons";
import { toggleSidebar } from "./shortcuts";

export function SidebarToggle() {
  return (
    <button type="button" className="sidebar-toggle" aria-label="Collapse or expand the sidebar" title="Collapse sidebar ([)" onClick={toggleSidebar}>
      <Icon name="chevron-right" size={15} style={{ transform: "rotate(180deg)" }} />
    </button>
  );
}

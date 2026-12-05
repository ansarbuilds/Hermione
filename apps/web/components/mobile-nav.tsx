"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Icon } from "./icons";
import { useT } from "@/lib/i18n";

/**
 * Compact top bar, slide-over drawer trigger, and bottom tab bar for iPhone
 * and compact iPad viewports (Phase F2/F3). Hidden on desktop via CSS.
 */
export function MobileNav({ slug, projectName, unread }: { slug: string; projectName: string; unread: number }) {
  const pathname = usePathname();
  const t = useT();
  const [open, setOpen] = useState(false);
  const base = `/w/${slug}`;

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    document.documentElement.classList.toggle("mobile-nav-open", open);
    return () => document.documentElement.classList.remove("mobile-nav-open");
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const isToday = pathname === `${base}/my-day`;
  const isInbox = pathname === `${base}/inbox` || pathname === `${base}/triage`;
  const isBoard = pathname === `${base}/board` || pathname.startsWith(`${base}/board/`);

  return (
    <>
      <header className="mobile-topbar">
        <button
          type="button"
          className="mobile-menu-btn"
          aria-label={open ? t("Close navigation") : t("Open navigation")}
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          <Icon name="layers" size={18} />
        </button>
        <Link className="mobile-brand" href={base}>
          {projectName}
        </Link>
        <button
          type="button"
          className="mobile-search-btn"
          aria-label={t("Search")}
          onClick={() => window.dispatchEvent(new Event("hermione:palette"))}
        >
          <Icon name="search" size={18} />
        </button>
      </header>

      {open ? <div className="mobile-drawer-backdrop" aria-hidden="true" onClick={() => setOpen(false)} /> : null}

      <nav className="mobile-tabbar" aria-label={t("Primary navigation")}>
        <Link href={`${base}/my-day`} aria-current={isToday ? "page" : undefined}>
          <Icon name="sun" size={20} />
          <span>{t("Today")}</span>
        </Link>
        <Link href={`${base}/inbox`} aria-current={isInbox ? "page" : undefined}>
          <span className="mobile-tab-icon">
            <Icon name="message" size={20} />
            {unread > 0 ? <span className="mobile-tab-badge" aria-label={t("{count} unread", { count: unread })}>{unread > 9 ? "9+" : unread}</span> : null}
          </span>
          <span>{t("Inbox")}</span>
        </Link>
        <Link className="mobile-tab-add" href={`${base}/issues/new`} aria-label={t("New issue")}>
          <Icon name="plus" size={22} />
        </Link>
        <Link href={`${base}/board`} aria-current={isBoard ? "page" : undefined}>
          <Icon name="board" size={20} />
          <span>{t("Board")}</span>
        </Link>
        <button type="button" onClick={() => window.dispatchEvent(new Event("hermione:palette"))}>
          <Icon name="search" size={20} />
          <span>{t("Search")}</span>
        </button>
      </nav>
    </>
  );
}

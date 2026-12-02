"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLayoutEffect, useRef, useState } from "react";
import { Icon, type IconName } from "./icons";
import { useT } from "@/lib/i18n";

type SectionId = "epics" | "board" | "backlog" | "issues" | "sprints" | "roadmap" | "calendar" | "workload" | "goals" | "reports" | "releases" | "pages";

const groups: { label: string; sections: { id: SectionId; label: string }[] }[] = [
  {
    label: "Planning",
    sections: [
      { id: "epics", label: "Epics" },
      { id: "board", label: "Board" },
      { id: "backlog", label: "Backlog" },
      { id: "issues", label: "Issues" },
      { id: "sprints", label: "Sprints" },
      { id: "roadmap", label: "Roadmap" },
      { id: "calendar", label: "Calendar" },
      { id: "workload", label: "Workload" },
      { id: "goals", label: "Goals" },
      { id: "reports", label: "Reports" },
      { id: "releases", label: "Releases" },
    ],
  },
  {
    label: "Knowledge",
    sections: [{ id: "pages", label: "Pages" }],
  },
];

const iconFor: Record<SectionId, IconName> = {
  epics: "epic",
  board: "board",
  backlog: "backlog",
  issues: "issues",
  sprints: "target",
  roadmap: "timeline",
  calendar: "calendar",
  workload: "users",
  goals: "target",
  reports: "layers",
  releases: "flag",
  pages: "pages",
};

export function WorkspaceNav({ slug, counts, unread, triage }: { slug: string; counts: Record<SectionId, number>; unread: number; triage?: number | null }) {
  const pathname = usePathname();
  const t = useT();
  const home = `/w/${slug}`;
  const nav = useRef<HTMLElement>(null);
  const [pill, setPill] = useState<{ y: number; h: number; ready: boolean } | null>(null);

  // The highlight travels from the last page to this one (DESIGN.md § Motion: things travel).
  useLayoutEffect(() => {
    const place = () => {
      const current = nav.current?.querySelector<HTMLElement>('a[aria-current="page"]');
      if (!current || !nav.current) return setPill(null);
      const y = current.getBoundingClientRect().top - nav.current.getBoundingClientRect().top;
      setPill((last) => ({ y, h: current.offsetHeight, ready: Boolean(last) }));
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [pathname]);

  return (
    <nav ref={nav} className="side-nav" aria-label={t("Workspace")} data-pill={pill ? "" : undefined}>
      {pill ? <span className="side-pill" aria-hidden="true" data-ready={pill.ready} style={{ transform: `translateY(${pill.y}px)`, height: pill.h }} /> : null}
      <div className="side-group">
        <Link href={home} aria-current={pathname === home ? "page" : undefined} title={t("Home")}>
          <span className="nav-label">
            <span className="nav-icon" data-section="home">
              <Icon name="sparkles" size={15} />
            </span>
            <span className="side-label">{t("Home")}</span>
          </span>
        </Link>
        <Link href={`${home}/my-day`} aria-current={pathname === `${home}/my-day` ? "page" : undefined} title={t("My day")}>
          <span className="nav-label">
            <span className="nav-icon" data-section="my-day">
              <Icon name="sun" size={15} />
            </span>
            <span className="side-label">{t("My day")}</span>
          </span>
        </Link>
        <Link href={`${home}/inbox`} aria-current={pathname === `${home}/inbox` ? "page" : undefined} title={t("Inbox")}>
          <span className="nav-label">
            <span className="nav-icon" data-section="inbox">
              <Icon name="message" size={15} />
              {unread ? <span className="nav-dot" aria-hidden="true" /> : null}
            </span>
            <span className="side-label">{t("Inbox")}</span>
          </span>
          {unread ? (
            <span className="count count-unread">
              <span aria-hidden="true">{unread}</span>
              <span className="sr-only">{t("{count} unread", { count: unread })}</span>
            </span>
          ) : null}
        </Link>
        {triage !== null && triage !== undefined ? (
          <Link href={`${home}/triage`} aria-current={pathname === `${home}/triage` ? "page" : undefined} title={t("Triage")}>
            <span className="nav-label">
              <span className="nav-icon" data-section="triage">
                <Icon name="layers" size={15} />
              </span>
              <span className="side-label">{t("Triage")}</span>
            </span>
            {triage ? <span className="count">{triage}</span> : null}
          </Link>
        ) : null}
      </div>
      {groups.map((group) => (
        <div key={group.label} className="side-group">
          <p className="side-group-label">{t(group.label)}</p>
          {group.sections.map((section) => {
            const href = `/w/${slug}/${section.id}`;
            const active = pathname === href || pathname.startsWith(`${href}/`);
            return (
              <Link key={section.id} href={href} aria-current={active ? "page" : undefined} title={t(section.label)}>
                <span className="nav-label">
                  <span className="nav-icon" data-section={section.id}>
                    <Icon name={iconFor[section.id]} size={15} />
                  </span>
                  <span className="side-label">{t(section.label)}</span>
                </span>
                <span className="count">
                  <span aria-hidden="true">{counts[section.id]}</span>
                  <span className="sr-only">{t("{count} items", { count: counts[section.id] })}</span>
                </span>
              </Link>
            );
          })}
        </div>
      ))}
      <div className="side-group">
        <p className="side-group-label">{t("Workspace")}</p>
        <Link href={`${home}/settings`} aria-current={pathname.startsWith(`${home}/settings`) ? "page" : undefined} title={t("Settings")}>
          <span className="nav-label">
            <span className="nav-icon" data-section="settings">
              <Icon name="gear" size={15} />
            </span>
            <span className="side-label">{t("Settings")}</span>
          </span>
        </Link>
      </div>
    </nav>
  );
}

"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon, type IconName } from "./icons";

type SectionId = "board" | "backlog" | "issues" | "sprints" | "roadmap" | "releases" | "pages";

const groups: { label: string; sections: { id: SectionId; label: string }[] }[] = [
  {
    label: "Planning",
    sections: [
      { id: "board", label: "Board" },
      { id: "backlog", label: "Backlog" },
      { id: "issues", label: "Issues" },
      { id: "sprints", label: "Sprints" },
      { id: "roadmap", label: "Roadmap" },
      { id: "releases", label: "Releases" },
    ],
  },
  {
    label: "Knowledge",
    sections: [{ id: "pages", label: "Pages" }],
  },
];

const iconFor: Record<SectionId, IconName> = {
  board: "board",
  backlog: "backlog",
  issues: "issues",
  sprints: "target",
  roadmap: "calendar",
  releases: "flag",
  pages: "pages",
};

export function WorkspaceNav({ slug, counts }: { slug: string; counts: Record<SectionId, number> }) {
  const pathname = usePathname();

  return (
    <nav className="side-nav" aria-label="Workspace">
      {groups.map((group) => (
        <div key={group.label} className="side-group">
          <p className="side-group-label">{group.label}</p>
          {group.sections.map((section) => {
            const href = `/w/${slug}/${section.id}`;
            const active = pathname === href || pathname.startsWith(`${href}/`);
            return (
              <Link key={section.id} href={href} aria-current={active ? "page" : undefined}>
                <span className="nav-label">
                  <span className="nav-icon" data-section={section.id}>
                    <Icon name={iconFor[section.id]} size={15} />
                  </span>
                  {section.label}
                </span>
                <span className="count">
                  <span aria-hidden="true">{counts[section.id]}</span>
                  <span className="sr-only">{counts[section.id]} items</span>
                </span>
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const sections = [
  { id: "board", label: "Board" },
  { id: "backlog", label: "Backlog" },
  { id: "issues", label: "Issues" },
  { id: "pages", label: "Pages" },
] as const;

export function WorkspaceNav({
  slug,
  counts,
}: {
  slug: string;
  counts: Record<(typeof sections)[number]["id"], number>;
}) {
  const pathname = usePathname();

  return (
    <nav className="side-nav" aria-label="Workspace">
      {sections.map((section) => {
        const href = `/w/${slug}/${section.id}`;
        const active = pathname === href || pathname.startsWith(`${href}/`);
        return (
          <Link key={section.id} href={href} aria-current={active ? "page" : undefined}>
            <span>{section.label}</span>
            <span className="count">{counts[section.id]}</span>
          </Link>
        );
      })}
    </nav>
  );
}

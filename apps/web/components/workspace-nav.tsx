"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const sections = [
  { id: "board", label: "Board" },
  { id: "backlog", label: "Backlog" },
  { id: "issues", label: "Issues" },
  { id: "pages", label: "Pages" },
] as const;

function Icon({ id }: { id: (typeof sections)[number]["id"] }) {
  const common = {
    className: "nav-icon",
    viewBox: "0 0 16 16",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.4,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
  if (id === "board") {
    return (
      <svg {...common}>
        <rect x="1.5" y="2" width="3.2" height="12" rx="1" />
        <rect x="6.4" y="2" width="3.2" height="8" rx="1" />
        <rect x="11.3" y="2" width="3.2" height="10" rx="1" />
      </svg>
    );
  }
  if (id === "backlog") {
    return (
      <svg {...common}>
        <path d="M3 4.5h10M3 8h10M3 11.5h6" />
      </svg>
    );
  }
  if (id === "issues") {
    return (
      <svg {...common}>
        <circle cx="8" cy="8" r="5.25" />
        <circle cx="8" cy="8" r="1.4" fill="currentColor" stroke="none" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <path d="M4 2.5h5.2L13 6.2V13a.8.8 0 0 1-.8.8H4.8A.8.8 0 0 1 4 13V2.5Z" />
      <path d="M9 2.7V6h3.2" />
    </svg>
  );
}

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
            <span className="nav-label">
              <Icon id={section.id} />
              {section.label}
            </span>
            <span className="count">
              <span aria-hidden="true">{counts[section.id]}</span>
              <span className="sr-only">{counts[section.id]} items</span>
            </span>
          </Link>
        );
      })}
    </nav>
  );
}

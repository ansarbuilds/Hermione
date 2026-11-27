"use client";

import Link from "next/link";
import { ProjectBadge } from "./project-badge";
import { useEffect, useRef, useState } from "react";
import { Icon } from "./icons";

type ProjectItem = { slug: string; name: string; key: string; icon?: string | null; color?: string | null; archived?: boolean };

export function WorkspaceSwitcher({ current, workspaces }: { current: ProjectItem; workspaces: ProjectItem[] }) {
  const [open, setOpen] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const active = workspaces.filter((item) => !item.archived || item.slug === current.slug);
  const archived = workspaces.filter((item) => item.archived && item.slug !== current.slug);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const esc = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  return (
    <div className="switcher" ref={root}>
      <button type="button" className="side-project" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((value) => !value)} title={current.name}>
        <ProjectBadge project={current} />
        <span className="project-text">
          <strong>{current.name}</strong>
          <span>
            <span className="mono">{current.key}</span> · {current.archived ? "Archived" : "Software project"}
          </span>
        </span>
        <Icon name="chevron-down" size={14} className="switcher-caret" />
      </button>
      {open ? (
        <div className="switcher-menu" role="menu" aria-label="Projects">
          <p className="switcher-label">Projects</p>
          {active.map((item) => (
            <Link key={item.slug} role="menuitem" href={`/w/${item.slug}`} aria-current={item.slug === current.slug ? "true" : undefined} onClick={() => setOpen(false)}>
              <ProjectBadge project={item} small />
              <span>{item.name}</span>
              {item.slug === current.slug ? <Icon name="check" size={14} /> : null}
            </Link>
          ))}
          {archived.length ? (
            <>
              <button type="button" role="menuitem" className="switcher-more" aria-expanded={showArchived} onClick={() => setShowArchived((value) => !value)}>
                <Icon name="folder" size={15} /> Archived ({archived.length})
                <Icon name="chevron-down" size={13} style={{ transform: showArchived ? "rotate(180deg)" : undefined }} />
              </button>
              {showArchived
                ? archived.map((item) => (
                    <Link key={item.slug} role="menuitem" href={`/w/${item.slug}`} className="switcher-archived" onClick={() => setOpen(false)}>
                      <ProjectBadge project={item} small />
                      <span>{item.name}</span>
                    </Link>
                  ))
                : null}
            </>
          ) : null}
          <hr />
          <Link role="menuitem" href={`/w/${current.slug}/portfolio`} onClick={() => setOpen(false)}>
            <Icon name="layers" size={15} /> All projects
          </Link>
          <Link role="menuitem" href="/new" onClick={() => setOpen(false)}>
            <Icon name="plus" size={15} /> New project
          </Link>
          <Link role="menuitem" href={`/w/${current.slug}/settings`} onClick={() => setOpen(false)}>
            <Icon name="palette" size={15} /> Project settings
          </Link>
        </div>
      ) : null}
    </div>
  );
}

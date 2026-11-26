"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Icon } from "./icons";

export function WorkspaceSwitcher({ current, workspaces }: { current: { slug: string; name: string; key: string }; workspaces: { slug: string; name: string; key: string }[] }) {
  const [open, setOpen] = useState(false);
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
        <span className="project-badge" aria-hidden="true">{current.key.slice(0, 2)}</span>
        <span className="project-text">
          <strong>{current.name}</strong>
          <span>
            <span className="mono">{current.key}</span> · Software project
          </span>
        </span>
        <Icon name="chevron-down" size={14} className="switcher-caret" />
      </button>
      {open ? (
        <div className="switcher-menu" role="menu" aria-label="Projects">
          <p className="switcher-label">Projects</p>
          {workspaces.map((item) => (
            <Link key={item.slug} role="menuitem" href={`/w/${item.slug}`} aria-current={item.slug === current.slug ? "true" : undefined} onClick={() => setOpen(false)}>
              <span className="project-badge small" aria-hidden="true">{item.key.slice(0, 2)}</span>
              <span>{item.name}</span>
              {item.slug === current.slug ? <Icon name="check" size={14} /> : null}
            </Link>
          ))}
          <hr />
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

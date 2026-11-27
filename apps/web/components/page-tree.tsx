"use client";

import Link from "next/link";
import { useState } from "react";
import { movePage } from "@/app/w/[workspace]/pages/actions";
import { useAction } from "./use-action";

export type TreePage = { id: string; title: string; slug: string; parentId: string | null; position: number; icon: string | null; archived: boolean };

type Drop = { id: string; where: "before" | "inside" } | null;

export function PageTree({
  pages,
  base,
  active,
  slug,
  editable = false,
}: {
  pages: TreePage[];
  base: string;
  active?: string;
  slug: string;
  editable?: boolean;
}) {
  const { run } = useAction();
  const [dragging, setDragging] = useState<string | null>(null);
  const [drop, setDrop] = useState<Drop>(null);
  const visible = pages.filter((page) => !page.archived);
  const children = (parentId: string | null) =>
    visible.filter((page) => page.parentId === parentId).sort((a, b) => a.position - b.position || a.title.localeCompare(b.title));

  function within(id: string, ancestor: string): boolean {
    let current = visible.find((page) => page.id === id);
    const seen = new Set<string>();
    while (current?.parentId && !seen.has(current.id)) {
      if (current.parentId === ancestor) return true;
      seen.add(current.id);
      current = visible.find((page) => page.id === current!.parentId);
    }
    return false;
  }

  function nodes(parentId: string | null) {
    const list = children(parentId);
    if (list.length === 0) return null;
    return (
      <ul className="tree">
        {list.map((page) => (
          <li key={page.id}>
            <Link
              href={`${base}/pages/${page.slug}`}
              data-menu="page"
              data-menu-id={page.id}
              data-menu-slug={page.slug}
              data-menu-title={page.title}
              data-menu-archived={page.archived}
              aria-current={page.slug === active ? "page" : undefined}
              draggable={editable}
              data-drop={drop?.id === page.id ? drop.where : undefined}
              onDragStart={(event) => {
                event.dataTransfer.setData("text/plain", page.id);
                event.dataTransfer.effectAllowed = "move";
                setDragging(page.id);
              }}
              onDragEnd={() => {
                setDragging(null);
                setDrop(null);
              }}
              onDragOver={(event) => {
                if (!dragging || dragging === page.id || within(page.id, dragging)) return;
                event.preventDefault();
                const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
                const where = event.clientY < rect.top + rect.height * 0.35 ? "before" : "inside";
                if (drop?.id !== page.id || drop.where !== where) setDrop({ id: page.id, where });
              }}
              onDragLeave={() => setDrop((current) => (current?.id === page.id ? null : current))}
              onDrop={(event) => {
                event.preventDefault();
                const moved = dragging;
                const target = drop;
                setDragging(null);
                setDrop(null);
                if (!moved || !target) return;
                const parent = target.where === "inside" ? page.id : page.parentId;
                const before = target.where === "before" ? page.id : null;
                void run(() => movePage(slug, moved, parent, before), target.where === "inside" ? `Moved under ${page.title}.` : "Page moved.");
              }}
            >
              {page.icon ? <span className="tree-icon">{page.icon}</span> : null}
              <span>{page.title}</span>
            </Link>
            {nodes(page.id)}
          </li>
        ))}
      </ul>
    );
  }

  return (
    <nav className="tree-nav" aria-label="Pages">
      {nodes(null)}
      {editable && dragging ? (
        <div
          className="tree-root-drop"
          data-over={drop?.id === "root"}
          onDragOver={(event) => {
            event.preventDefault();
            setDrop({ id: "root", where: "inside" });
          }}
          onDragLeave={() => setDrop(null)}
          onDrop={(event) => {
            event.preventDefault();
            const moved = dragging;
            setDragging(null);
            setDrop(null);
            if (moved) void run(() => movePage(slug, moved, null, null), "Moved to the top level.");
          }}
        >
          Drop here for the top level
        </div>
      ) : null}
      {editable ? <p className="tree-hint">Drag pages to reorder or nest them.</p> : null}
    </nav>
  );
}

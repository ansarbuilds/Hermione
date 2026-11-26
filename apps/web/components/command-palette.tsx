"use client";

import type { IssueType } from "@hermione/domain";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Icon, TypeIcon, type IconName } from "./icons";

export type PaletteItem =
  | { kind: "nav"; id: string; label: string; href: string; icon: IconName }
  | { kind: "issue"; id: string; label: string; href: string; key: string; type: IssueType }
  | { kind: "page"; id: string; label: string; href: string };

function score(item: PaletteItem, query: string): number {
  if (!query) return 1;
  const q = query.toLowerCase();
  const label = item.label.toLowerCase();
  const key = item.kind === "issue" ? item.key.toLowerCase() : "";
  if (key === q) return 100;
  if (key.startsWith(q)) return 80;
  if (label.startsWith(q)) return 60;
  if (label.includes(q)) return 40;
  if (key.includes(q)) return 30;
  // Loose subsequence match, so "kbs" finds "Kanban board for the sprint".
  let i = 0;
  for (const ch of label) if (ch === q[i]) i += 1;
  return i === q.length ? 10 : 0;
}

export function CommandPalette({ items }: { items: PaletteItem[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen((value) => !value);
      }
    }
    function onOpen() {
      setOpen(true);
    }
    window.addEventListener("keydown", onKey);
    window.addEventListener("hermione:palette", onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("hermione:palette", onOpen);
    };
  }, []);

  useEffect(() => {
    if (open) {
      setQuery("");
      setActive(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  const results = useMemo(
    () =>
      items
        .map((item) => ({ item, s: score(item, query.trim()) }))
        .filter((row) => row.s > 0)
        .sort((a, b) => b.s - a.s)
        .slice(0, 12)
        .map((row) => row.item),
    [items, query],
  );

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  if (!open) return null;

  function go(item: PaletteItem | undefined) {
    if (!item) return;
    setOpen(false);
    router.push(item.href);
  }

  return (
    <div className="palette-backdrop" onMouseDown={() => setOpen(false)}>
      <div
        className="palette"
        role="dialog"
        aria-modal="true"
        aria-label="Go to"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="palette-input">
          <Icon name="search" size={18} />
          <input
            ref={inputRef}
            value={query}
            placeholder="Jump to an issue, a page, or a view…"
            aria-label="Search issues and pages"
            aria-controls="palette-results"
            aria-activedescendant={results[active] ? `palette-${results[active].id}` : undefined}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") setOpen(false);
              else if (event.key === "ArrowDown") {
                event.preventDefault();
                setActive((value) => Math.min(value + 1, results.length - 1));
              } else if (event.key === "ArrowUp") {
                event.preventDefault();
                setActive((value) => Math.max(value - 1, 0));
              } else if (event.key === "Enter") {
                event.preventDefault();
                go(results[active]);
              }
            }}
          />
          <kbd>esc</kbd>
        </div>
        <ul className="palette-results" id="palette-results" role="listbox" ref={listRef}>
          {results.length === 0 ? <li className="palette-empty">Nothing matches “{query}”.</li> : null}
          {results.map((item, index) => (
            <li
              key={item.id}
              id={`palette-${item.id}`}
              role="option"
              aria-selected={index === active}
              data-index={index}
              onMouseMove={() => setActive(index)}
              onClick={() => go(item)}
            >
              <span className="palette-glyph">
                {item.kind === "issue" ? (
                  <TypeIcon type={item.type} />
                ) : item.kind === "page" ? (
                  <Icon name="file" />
                ) : (
                  <Icon name={item.icon} />
                )}
              </span>
              {item.kind === "issue" ? <span className="mono palette-key">{item.key}</span> : null}
              <span className="palette-label">{item.label}</span>
              <span className="palette-kind">{item.kind === "nav" ? "View" : item.kind === "issue" ? "Issue" : "Page"}</span>
              <Icon name="corner" size={14} className="palette-enter" />
            </li>
          ))}
        </ul>
        <footer className="palette-foot">
          <span><kbd>↑</kbd><kbd>↓</kbd> to move</span>
          <span><kbd>↵</kbd> to open</span>
          <span><kbd>⌘</kbd><kbd>K</kbd> to toggle</span>
        </footer>
      </div>
    </div>
  );
}

export function PaletteTrigger() {
  return (
    <button
      type="button"
      className="search-trigger"
      onClick={() => window.dispatchEvent(new Event("hermione:palette"))}
    >
      <Icon name="search" size={15} />
      <span>Search or jump to…</span>
      <kbd>⌘K</kbd>
    </button>
  );
}

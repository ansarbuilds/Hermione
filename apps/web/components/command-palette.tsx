"use client";

import { keyCaps, keyText, useApple } from "@/lib/platform";
import { locales } from "@/lib/i18n";
import type { IssueType } from "@hermione/domain";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { paletteItems } from "@/app/palette-actions";
import { quickCreateIssue } from "@/app/w/[workspace]/board/actions";
import { updateIssueField } from "@/app/w/[workspace]/issues/work-actions";
import { settingsCatalog } from "@/lib/palette-catalog";
import { accents, contrasts, densities, fonts, themes, updateAppearance, type Appearance } from "./appearance";
import { Icon, TypeIcon, type IconName } from "./icons";
import { toast } from "./toaster";

export type PaletteItem =
  | { kind: "nav"; id: string; label: string; href: string; icon: IconName }
  | { kind: "issue"; id: string; label: string; href: string; key: string; type: IssueType; text: string }
  | { kind: "page"; id: string; label: string; href: string; text: string; icon?: string | null }
  | { kind: "action"; id: string; label: string; icon: IconName; run: ActionId; href?: string; hint?: string; words?: string; patch?: Partial<Appearance> };

type ActionId = "href" | "theme" | "sidebar" | "shortcuts" | "status" | "assistant" | "quick" | "appearance" | "history";

type Recent = { id: string; at: number };

type Scored = { item: PaletteItem; score: number; snippet: string | null };

/** Search filters (C16): Tab cycles them, ">" means commands, "/" means pages. */
type Scope = "all" | "issue" | "page" | "action" | "nav";
const scopes: { id: Scope; label: string }[] = [
  { id: "all", label: "All" },
  { id: "issue", label: "Issues" },
  { id: "page", label: "Pages" },
  { id: "action", label: "Commands" },
  { id: "nav", label: "Views" },
];

function scopeOf(raw: string, chosen: Scope): { scope: Scope; q: string } {
  if (raw.startsWith(">")) return { scope: "action", q: raw.slice(1).trim() };
  if (raw.startsWith("/")) return { scope: "page", q: raw.slice(1).trim() };
  return { scope: chosen, q: raw };
}

function snippetAround(text: string, query: string): string | null {
  const index = text.toLowerCase().indexOf(query);
  if (index < 0) return null;
  const start = Math.max(0, index - 40);
  const end = Math.min(text.length, index + query.length + 60);
  return `${start > 0 ? "…" : ""}${text.slice(start, end).replace(/\s+/g, " ")}${end < text.length ? "…" : ""}`;
}

function score(item: PaletteItem, raw: string): Scored {
  const q = raw.toLowerCase();
  if (!q) return { item, score: 1, snippet: null };
  const label = item.label.toLowerCase();
  const key = item.kind === "issue" ? item.key.toLowerCase() : "";
  if (key && key === q) return { item, score: 100, snippet: null };
  if (key.startsWith(q)) return { item, score: 80, snippet: null };
  if (label.startsWith(q)) return { item, score: 60, snippet: null };
  if (label.includes(q)) return { item, score: 45, snippet: null };
  if (item.kind === "action" && item.words && q.split(/\s+/).every((word) => item.words!.includes(word) || label.includes(word))) return { item, score: 30, snippet: null };
  if (key.includes(q)) return { item, score: 35, snippet: null };
  if ((item.kind === "issue" || item.kind === "page") && q.length >= 3) {
    const snippet = snippetAround(item.text, q);
    if (snippet) return { item, score: 20, snippet };
  }
  // Loose subsequence match, so "kbs" finds "Kanban board for the sprint".
  let i = 0;
  for (const ch of label) if (ch === q[i]) i += 1;
  return { item, score: i === q.length ? 8 : 0, snippet: null };
}

function readRecent(): Recent[] {
  try {
    return JSON.parse(localStorage.getItem("hermione-recent") ?? "[]") as Recent[];
  } catch {
    return [];
  }
}

export function CommandPalette({ items: navItems, revision, statuses, slug }: { items: PaletteItem[]; revision: number; statuses: { id: string; name: string; key: string }[]; slug: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const apple = useApple();
  const [open, setOpen] = useState(false);
  // Issues and pages load when the palette opens (and again after a change), so pages stay light.
  const [loaded, setLoaded] = useState<{ slug: string; revision: number; items: PaletteItem[] } | null>(null);
  const fresh = loaded && loaded.slug === slug && loaded.revision === revision;
  useEffect(() => {
    if (!open || fresh) return;
    let cancelled = false;
    void paletteItems(slug).then((result) => {
      if (!cancelled && result.ok) setLoaded({ slug, revision, items: result.value });
    });
    return () => {
      cancelled = true;
    };
  }, [open, fresh, slug, revision]);
  const items = useMemo(() => [...navItems, ...(loaded?.slug === slug ? loaded.items : [])], [navItems, loaded, slug]);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [recent, setRecent] = useState<Recent[]>([]);
  const [chosenScope, setScope] = useState<Scope>("all");
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const currentIssue = useMemo(() => {
    const match = /\/issues\/([A-Z][A-Z0-9]{1,9}-\d+)$/.exec(pathname);
    return match ? items.find((item): item is Extract<PaletteItem, { kind: "issue" }> => item.kind === "issue" && item.key === match[1]) ?? null : null;
  }, [pathname, items]);

  // Remember issues and pages as they are opened (by address, so it works before search items load).
  useEffect(() => {
    if (!/\/w\/[^/]+\/(issues\/[A-Z][A-Z0-9]{1,9}-\d+|pages\/(?!new$)[^/]+)$/.test(pathname)) return;
    const next = [{ id: pathname, at: Date.now() }, ...readRecent().filter((entry) => entry.id !== pathname)].slice(0, 8);
    try {
      localStorage.setItem("hermione-recent", JSON.stringify(next));
    } catch {}
  }, [pathname]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen((value) => !value);
      }
    }
    const onOpen = () => setOpen(true);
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
      setScope("all");
      setRecent(readRecent());
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  const actions: PaletteItem[] = useMemo(
    () => [
      { kind: "action", id: "act-assistant", label: "Ask Hermione to do something", icon: "sparkles", run: "assistant", hint: "⌘J" },
      { kind: "action", id: "act-issue", label: "Create an issue", icon: "plus", run: "href", href: `/w/${slug}/issues/new`, hint: "C" },
      { kind: "action", id: "act-page", label: "Create a page", icon: "pages", run: "href", href: `/w/${slug}/pages/new` },
      ...(currentIssue
        ? statuses.map(
            (status): PaletteItem => ({ kind: "action", id: `act-status-${status.id}`, label: `Move ${currentIssue.key} to ${status.name}`, icon: "arrow-right", run: "status" }),
          )
        : []),
      { kind: "action", id: "act-theme", label: "Switch between light and dark", icon: "moon", run: "theme" },
      { kind: "action", id: "act-sidebar", label: "Collapse or expand the sidebar", icon: "board", run: "sidebar", hint: "[" },
      { kind: "action", id: "act-shortcuts", label: "Show keyboard shortcuts", icon: "command", run: "shortcuts", hint: "?" },
      { kind: "action", id: "act-history", label: "Show undo history", icon: "history", run: "history", hint: "⌘⇧H", words: "undo redo history go back revert changes" },
      { kind: "action", id: "act-sprint", label: "Plan a sprint", icon: "target", run: "href", href: `/w/${slug}/sprints`, words: "new sprint start complete" },
      { kind: "action", id: "act-release", label: "Add a release", icon: "flag", run: "href", href: `/w/${slug}/releases`, words: "version ship new release" },
      { kind: "action", id: "act-myday", label: "Plan my day", icon: "sun", run: "href", href: `/w/${slug}/my-day`, words: "today focus my day" },
      { kind: "action", id: "act-export", label: "Export this project", icon: "download", run: "href", href: `/w/${slug}/settings?section=data`, words: "backup json csv download" },
      { kind: "action", id: "act-import", label: "Import issues", icon: "file", run: "href", href: `/w/${slug}/settings?section=data`, words: "jira csv linear github upload" },
      { kind: "action", id: "act-new-project", label: "Create a project", icon: "plus", run: "href", href: "/new", words: "new project workspace" },
      ...themes.map((theme): PaletteItem => ({ kind: "action", id: `act-theme-${theme.id}`, label: `Theme: ${theme.label}`, icon: theme.icon, run: "appearance", patch: { theme: theme.id }, words: "appearance mode dark light system auto" })),
      ...accents.map((accent): PaletteItem => ({ kind: "action", id: `act-accent-${accent.id}`, label: `Colour: ${accent.label}`, icon: "palette", run: "appearance", patch: { accent: accent.id }, words: "accent color colour appearance" })),
      ...fonts.map((font): PaletteItem => ({ kind: "action", id: `act-font-${font.id}`, label: `Font: ${font.label}`, icon: "type", run: "appearance", patch: { font: font.id }, words: "typeface font appearance" })),
      ...contrasts.map((contrast): PaletteItem => ({ kind: "action", id: `act-contrast-${contrast.id}`, label: `Contrast: ${contrast.label}`, icon: "sun", run: "appearance", patch: { contrast: contrast.id }, words: "high contrast accessibility readability solid glass appearance" })),
      ...locales.map((locale): PaletteItem => ({ kind: "action", id: `act-language-${locale.id}`, label: `Language: ${locale.label}`, icon: "sun", run: "appearance", patch: { language: locale.id }, words: "language langue french français english translate locale" })),
      ...densities.map((density): PaletteItem => ({ kind: "action", id: `act-density-${density.id}`, label: `Density: ${density.label}`, icon: "layers", run: "appearance", patch: { density: density.id }, words: "spacing density compact appearance" })),
      ...(["small", "normal", "large", "larger"] as const).map((size): PaletteItem => ({ kind: "action", id: `act-text-${size}`, label: `Text size: ${size[0]!.toUpperCase()}${size.slice(1)}`, icon: "type", run: "appearance", patch: { text: size }, words: "font size bigger smaller zoom appearance" })),
      ...settingsCatalog.map((entry): PaletteItem => ({ kind: "action", id: `act-setting-${entry.label}`, label: `Settings: ${entry.label}`, icon: entry.icon, run: "href", href: `/w/${slug}/settings?section=${entry.section}`, words: `settings preferences ${entry.words}` })),
    ],
    [slug, statuses, currentIssue],
  );

  const all = useMemo(() => [...actions, ...items], [actions, items]);

  const { scope, q: scoped } = scopeOf(query.trim(), chosenScope);
  const recents = useMemo(() => {
    const byId = new Map<string, PaletteItem>(all.map((item) => [item.kind === "issue" || item.kind === "page" ? item.href : `cmd:${item.id}`, item]));
    return recent.map((entry) => byId.get(entry.id)).filter((item): item is PaletteItem => Boolean(item));
  }, [all, recent]);

  const results: Scored[] = useMemo(() => {
    const q = scoped;
    const inScope = (item: PaletteItem) => scope === "all" || item.kind === scope;
    if (!q) {
      if (scope !== "all") return all.filter(inScope).slice(0, 40).map((item) => ({ item, score: 1, snippet: null }));
      const navs = items.filter((item) => item.kind === "nav");
      const seen = new Set(recents.map((item) => item.id));
      return [...recents, ...[...actions.slice(0, currentIssue ? 3 + statuses.length : 3), ...navs].filter((item) => !seen.has(item.id))].map((item) => ({ item, score: 1, snippet: null }));
    }
    // Anything typed can become an issue, with quick-add shorthand (C2). "+" puts it first.
    const text = q.replace(/^\+\s*/, "");
    const quick: Scored[] = text.length > 2 && (scope === "all" || scope === "issue") ? [{ item: { kind: "action", id: "act-quick", label: `Create “${text}”`, icon: "plus", run: "quick", hint: "p1 @name #label friday" }, score: 1, snippet: null }] : [];
    const found = all
      .filter(inScope)
      .map((item) => score(item, q))
      .filter((row) => row.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 13);
    return q.startsWith("+") ? [...quick, ...found] : [...found, ...quick];
  }, [all, actions, items, scoped, scope, recents, currentIssue, statuses.length]);

  const recentCount = query.trim() || scope !== "all" ? 0 : recents.length;

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  if (!open) return null;

  async function go(row: Scored | undefined) {
    if (!row) return;
    const item = row.item;
    setOpen(false);
    // Commands and views count as recent too (C16); issues and pages are recorded when opened.
    if (item.kind === "action" || item.kind === "nav") {
      const next = [{ id: `cmd:${item.id}`, at: Date.now() }, ...readRecent().filter((entry) => entry.id !== `cmd:${item.id}`)].slice(0, 8);
      try {
        localStorage.setItem("hermione-recent", JSON.stringify(next));
      } catch {}
    }
    if (item.kind !== "action") {
      router.push(item.href);
      return;
    }
    switch (item.run) {
      case "href":
        router.push(item.href!);
        break;
      case "theme":
        window.dispatchEvent(new Event("hermione:toggle-theme"));
        break;
      case "appearance":
        if (item.patch) {
          updateAppearance(item.patch);
          toast({ message: `${item.label.replace(":", " set to")}.`, tone: "success" });
        }
        break;
      case "sidebar":
        window.dispatchEvent(new Event("hermione:toggle-sidebar"));
        break;
      case "shortcuts":
        window.dispatchEvent(new Event("hermione:shortcuts"));
        break;
      case "assistant":
        window.dispatchEvent(new Event("hermione:assistant"));
        break;
      case "history":
        window.dispatchEvent(new Event("hermione:undo-history"));
        break;
      case "quick": {
        const result = await quickCreateIssue(slug, null, query.trim().replace(/^\+\s*/, ""), true);
        if (result.ok) {
          toast({ message: `${result.value} created.`, tone: "success" });
          router.push(`/w/${slug}/issues/${result.value}`);
        } else toast({ message: result.error, tone: "error" });
        break;
      }
      case "status": {
        if (!currentIssue) break;
        const statusId = item.id.replace("act-status-", "");
        const result = await updateIssueField(slug, currentIssue.id.replace("issue-", ""), "statusId", statusId);
        if (result.ok) {
          toast({ message: item.label.replace("Move", "Moved"), tone: "success" });
          router.refresh();
        } else toast({ message: result.error, tone: "error" });
        break;
      }
    }
  }

  return (
    <div className="palette-backdrop" onMouseDown={() => setOpen(false)}>
      <div className="palette" role="dialog" aria-modal="true" aria-label="Search and commands" onMouseDown={(event) => event.stopPropagation()}>
        <div className="palette-input">
          <Icon name="search" size={18} />
          <input
            ref={inputRef}
            value={query}
            placeholder="Search issues, pages and text, or run a command…"
            aria-label="Search issues, pages and commands"
            aria-controls="palette-results"
            aria-activedescendant={results[active] ? `palette-${results[active].item.id}` : undefined}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") setOpen(false);
              else if (event.key === "Tab") {
                event.preventDefault();
                const at = scopes.findIndex((entry) => entry.id === chosenScope);
                setScope(scopes[(at + (event.shiftKey ? scopes.length - 1 : 1)) % scopes.length]!.id);
                setActive(0);
              }
              else if (event.key === "ArrowDown") {
                event.preventDefault();
                setActive((value) => Math.min(value + 1, results.length - 1));
              } else if (event.key === "ArrowUp") {
                event.preventDefault();
                setActive((value) => Math.max(value - 1, 0));
              } else if (event.key === "Enter") {
                event.preventDefault();
                void go(results[active]);
              }
            }}
          />
          <kbd>esc</kbd>
        </div>
        <div className="palette-scopes" role="radiogroup" aria-label="Search in">
          {scopes.map((entry) => (
            <button
              key={entry.id}
              type="button"
              role="radio"
              aria-checked={scope === entry.id}
              className="palette-scope"
              onClick={() => {
                setScope(entry.id);
                setActive(0);
                if (query.startsWith(">") || query.startsWith("/")) setQuery(query.slice(1).trimStart());
                inputRef.current?.focus();
              }}
            >
              {entry.label}
            </button>
          ))}
          <span className="palette-scope-hint">
            <kbd>tab</kbd> to switch, <kbd>&gt;</kbd> for commands, <kbd>/</kbd> for pages
          </span>
        </div>
        <ul className="palette-results" id="palette-results" role="listbox" ref={listRef}>
          {results.length === 0 ? <li className="palette-empty">{scoped ? <>Nothing matches “{scoped}”{scope !== "all" ? ` in ${scopes.find((entry) => entry.id === scope)!.label.toLowerCase()}` : ""}.</> : "Nothing here yet."}</li> : null}
          {results.map((row, index) => {
            const item = row.item;
            const section =
              !query.trim() && index === 0 && recentCount ? "Recent" : !query.trim() && index === recentCount ? "Suggestions" : null;
            return (
              <li key={item.id} role="presentation">
                {section ? <p className="palette-section">{section}</p> : null}
                <div
                  id={`palette-${item.id}`}
                  role="option"
                  className="palette-option"
                  aria-selected={index === active}
                  data-index={index}
                  onMouseMove={() => setActive(index)}
                  onClick={() => void go(row)}
                >
                  <span className="palette-glyph">
                    {item.kind === "issue" ? (
                      <TypeIcon type={item.type} />
                    ) : item.kind === "page" ? (
                      item.icon ? <span className="palette-emoji">{item.icon}</span> : <Icon name="file" />
                    ) : (
                      <Icon name={item.icon} />
                    )}
                  </span>
                  {item.kind === "issue" ? <span className="mono palette-key">{item.key}</span> : null}
                  <span className="palette-label">
                    {item.label}
                    {row.snippet ? <span className="palette-snippet">{row.snippet}</span> : null}
                  </span>
                  {item.kind === "action" && item.hint ? <kbd>{item.hint}</kbd> : null}
                  <span className="palette-kind">{item.kind === "nav" ? "View" : item.kind === "issue" ? "Issue" : item.kind === "page" ? "Page" : "Command"}</span>
                  <Icon name="corner" size={14} className="palette-enter" />
                </div>
              </li>
            );
          })}
        </ul>
        <footer className="palette-foot">
          <span><kbd>↑</kbd><kbd>↓</kbd> to move</span>
          <span><kbd>↵</kbd> to open</span>
          <span>{keyCaps(["⌘", "K"], apple).map((cap) => <kbd key={cap}>{cap}</kbd>)} to toggle</span>
          <span><kbd>?</kbd> all shortcuts</span>
        </footer>
      </div>
    </div>
  );
}

export function PaletteTrigger() {
  const apple = useApple();
  return (
    <button type="button" className="search-trigger" onClick={() => window.dispatchEvent(new Event("hermione:palette"))}>
      <Icon name="search" size={15} />
      <span>Search or jump to…</span>
      <kbd>{keyText("⌘K", apple)}</kbd>
    </button>
  );
}

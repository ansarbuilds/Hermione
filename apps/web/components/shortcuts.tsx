"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { undoLast } from "@/app/w/[workspace]/settings/actions";
import { Icon } from "./icons";
import { toast } from "./toaster";

const groups: { title: string; keys: { combo: string[]; label: string }[] }[] = [
  {
    title: "Anywhere",
    keys: [
      { combo: ["⌘", "K"], label: "Search and commands" },
      { combo: ["⌘", "J"], label: "Ask Hermione to do something" },
      { combo: ["/"], label: "Search" },
      { combo: ["C"], label: "Create an issue" },
      { combo: ["["], label: "Collapse or expand the sidebar" },
      { combo: ["⌘", "Z"], label: "Undo the last change" },
      { combo: ["⌘", "⇧", "H"], label: "Undo history: go back to any recent change" },
      { combo: ["⇧", "⌘", "Z"], label: "Redo" },
      { combo: ["?"], label: "This list" },
    ],
  },
  {
    title: "Go to",
    keys: [
      { combo: ["G", "H"], label: "Home" },
      { combo: ["G", "B"], label: "Board" },
      { combo: ["G", "L"], label: "Backlog" },
      { combo: ["G", "I"], label: "Issues" },
      { combo: ["G", "S"], label: "Sprints" },
      { combo: ["G", "R"], label: "Roadmap" },
      { combo: ["G", "P"], label: "Pages" },
      { combo: ["G", "N"], label: "Inbox" },
      { combo: ["⌘", "["], label: "Back (desktop app)" },
      { combo: ["⌘", "]"], label: "Forward (desktop app)" },
    ],
  },
  {
    title: "Board",
    keys: [
      { combo: ["Space"], label: "Pick up or drop the focused card" },
      { combo: ["←", "→"], label: "Move a picked-up card between columns" },
      { combo: ["↑", "↓"], label: "Move it within the column" },
      { combo: ["Esc"], label: "Put it back" },
      { combo: ["↵"], label: "Open the focused card" },
    ],
  },
  {
    title: "Writing",
    keys: [
      { combo: ["/"], label: "Insert a block (at the start of a line)" },
      { combo: ["@"], label: "Mention someone" },
      { combo: ["⌘", "B"], label: "Bold" },
      { combo: ["⌘", "I"], label: "Italic" },
      { combo: ["⌘", "K"], label: "Link (in the editor)" },
      { combo: ["⌘", "↵"], label: "Send a comment" },
    ],
  },
];

const goTo: Record<string, string> = { h: "", b: "board", l: "backlog", i: "issues", s: "sprints", r: "roadmap", p: "pages", n: "inbox" };

function typing(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || Boolean(target.closest("input, textarea, select, [role='listbox'], [contenteditable='true']"));
}

export function toggleSidebar() {
  const root = document.documentElement;
  const collapsed = root.dataset.sidebar !== "collapsed";
  if (collapsed) root.dataset.sidebar = "collapsed";
  else delete root.dataset.sidebar;
  try {
    localStorage.setItem("hermione-sidebar", collapsed ? "collapsed" : "open");
  } catch {}
}

export function Shortcuts({ slug }: { slug: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const pending = useRef<{ key: string; at: number } | null>(null);
  const dialog = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onToggle = () => toggleSidebar();
    const onShow = () => setOpen(true);
    window.addEventListener("hermione:toggle-sidebar", onToggle);
    window.addEventListener("hermione:shortcuts", onShow);

    function onKey(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && (event.key === "[" || event.key === "]") && document.documentElement.classList.contains("desktop")) {
        event.preventDefault();
        if (event.key === "[") history.back();
        else history.forward();
        return;
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z" && !typing(event.target)) {
        event.preventDefault();
        const direction = event.shiftKey ? "redo" : "undo";
        void undoLast(slug, direction).then((result) => {
          if (result.ok) {
            toast({
              message: direction === "undo" ? "Undid the last change." : "Redid the change.",
              action: { label: direction === "undo" ? "Redo" : "Undo", run: () => void undoLast(slug, direction === "undo" ? "redo" : "undo").then(() => router.refresh()) },
            });
            router.refresh();
          } else toast({ message: result.error });
        });
        return;
      }
      if (event.key === "Escape" && document.querySelector(".shortcuts-backdrop")) {
        setOpen(false);
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey || typing(event.target)) return;
      if (document.querySelector(".palette-backdrop:not(.shortcuts-backdrop)")) return;
      const key = event.key.toLowerCase();
      const now = Date.now();
      if (pending.current?.key === "g" && now - pending.current.at < 1200 && key in goTo) {
        event.preventDefault();
        pending.current = null;
        router.push(`/w/${slug}${goTo[key] ? `/${goTo[key]}` : ""}`);
        return;
      }
      pending.current = null;
      if (key === "g") {
        pending.current = { key, at: now };
      } else if (key === "c") {
        event.preventDefault();
        router.push(`/w/${slug}/issues/new`);
      } else if (key === "/") {
        event.preventDefault();
        window.dispatchEvent(new Event("hermione:palette"));
      } else if (event.key === "?") {
        event.preventDefault();
        setOpen((value) => !value);
      } else if (key === "[") {
        event.preventDefault();
        toggleSidebar();
      } else if (key === "escape") {
        setOpen(false);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("hermione:toggle-sidebar", onToggle);
      window.removeEventListener("hermione:shortcuts", onShow);
    };
  }, [router, slug]);

  useEffect(() => {
    if (open) dialog.current?.focus();
  }, [open]);

  if (!open) return null;
  return (
    <div className="palette-backdrop shortcuts-backdrop" onMouseDown={() => setOpen(false)}>
      <div
        className="palette shortcuts"
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard shortcuts"
        tabIndex={-1}
        ref={dialog}
        onMouseDown={(event) => event.stopPropagation()}
        onKeyDown={(event) => event.key === "Escape" && setOpen(false)}
      >
        <header className="shortcuts-head">
          <h2>
            <Icon name="command" size={16} /> Keyboard shortcuts
          </h2>
          <button type="button" className="icon-button" aria-label="Close" onClick={() => setOpen(false)}>
            <Icon name="plus" size={18} style={{ transform: "rotate(45deg)" }} />
          </button>
        </header>
        <div className="shortcuts-grid">
          {groups.map((group) => (
            <section key={group.title}>
              <h3>{group.title}</h3>
              <dl>
                {group.keys.map((item) => (
                  <div key={item.label}>
                    <dt>{item.label}</dt>
                    <dd>
                      {item.combo.map((part, i) => (
                        <kbd key={i}>{part}</kbd>
                      ))}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}

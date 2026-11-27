"use client";

import { keyCaps, keyText, useApple } from "@/lib/platform";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { undoLast } from "@/app/w/[workspace]/settings/actions";
import { Icon } from "./icons";
import { toast } from "./toaster";
import { keyLabel, keymap } from "@/lib/keymap";
import { useT } from "@/lib/i18n";

const groups: { title: string; keys: { combo: string[]; label: string }[] }[] = [
  {
    title: "Anywhere",
    keys: [
      { combo: ["⌘", "K"], label: "Search and commands" },
      { combo: ["⌘", "J"], label: "Ask Hermione to do something" },
      { combo: ["⌘", "Z"], label: "Undo the last change" },
      { combo: ["⌘", "⇧", "H"], label: "Undo history: go back to any recent change" },
      { combo: ["⇧", "⌘", "Z"], label: "Redo" },
    ],
  },
  {
    title: "Go to",
    keys: [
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


function typing(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || Boolean(target.closest("input, textarea, select, [role='listbox'], [contenteditable='true']"));
}

/** The fixed ⌘ shortcuts, with the ones the person can change (C41) put in their groups. */
function withKeymap(base: typeof groups): typeof groups {
  const map = keymap().filter((item) => item.keys);
  const extra = (group: string) => map.filter((item) => item.group === group).map((item) => ({ combo: keyLabel(item.keys).split(" then "), label: item.label }));
  return [
    { ...base[0]!, keys: [...extra("Anywhere"), ...base[0]!.keys] },
    { ...base[1]!, keys: [...extra("Go to"), ...base[1]!.keys] },
    ...base.slice(2),
  ];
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
  const t = useT();
  const apple = useApple();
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
      const key = event.key.length === 1 ? event.key.toLowerCase() : event.key.toLowerCase();
      if (key === "escape") {
        setOpen(false);
        pending.current = null;
        return;
      }
      if (event.key.length !== 1) return;
      const now = Date.now();
      // The person's own keys (C41), read fresh so a change in Settings applies at once.
      const bindings = keymap().filter((item) => item.keys);
      const chord = pending.current && now - pending.current.at < 1200 ? `${pending.current.key} ${key}` : null;
      pending.current = null;
      const hit = (chord && bindings.find((item) => item.keys === chord)) || bindings.find((item) => item.keys === key);
      if (!hit && bindings.some((item) => item.keys.startsWith(`${key} `))) {
        pending.current = { key, at: now };
        return;
      }
      if (!hit) return;
      event.preventDefault();
      if (hit.id === "help") setOpen((value) => !value);
      else if (hit.id === "sidebar") toggleSidebar();
      else if (hit.event) window.dispatchEvent(new Event(hit.event));
      else if (hit.path !== undefined) router.push(`/w/${slug}${hit.path ? `/${hit.path}` : ""}`);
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
        aria-label={t("Keyboard shortcuts")}
        tabIndex={-1}
        ref={dialog}
        onMouseDown={(event) => event.stopPropagation()}
        onKeyDown={(event) => event.key === "Escape" && setOpen(false)}
      >
        <header className="shortcuts-head">
          <h2>
            <Icon name="command" size={16} /> {t("Keyboard shortcuts")}
          </h2>
          <button type="button" className="icon-button" aria-label={t("Close")} onClick={() => setOpen(false)}>
            <Icon name="plus" size={18} style={{ transform: "rotate(45deg)" }} />
          </button>
        </header>
        <p className="shortcuts-edit">
          <Link href={`/w/${slug}/settings?section=keyboard`} onClick={() => setOpen(false)}>{t("Change these shortcuts")}</Link>
        </p>
        <div className="shortcuts-grid">
          {withKeymap(groups).map((group) => (
            <section key={group.title}>
              <h3>{t(group.title)}</h3>
              <dl>
                {group.keys.map((item) => (
                  <div key={item.label}>
                    <dt>{item.label}</dt>
                    <dd>
                      {keyCaps(item.combo, apple).map((part, i) => (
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

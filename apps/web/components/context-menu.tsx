"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { deleteIssues, setArchived, updateIssueField } from "@/app/w/[workspace]/issues/work-actions";
import { setPageArchived, trashPage } from "@/app/w/[workspace]/pages/actions";
import { Icon, type IconName } from "./icons";
import { toast } from "./toaster";
import { useAction } from "./use-action";
import { useT } from "@/lib/i18n";

type Target =
  | { kind: "issue"; id: string; key: string; archived: boolean }
  | { kind: "page"; id: string; slug: string; title: string; archived: boolean };

type Item = { label: string; icon?: IconName; danger?: boolean; next?: "status" | "priority"; act?: () => void | Promise<unknown> };

const priorities = [
  ["highest", "Highest"],
  ["high", "High"],
  ["medium", "Medium"],
  ["low", "Low"],
  ["lowest", "Lowest"],
] as const;

/** Read what a right-clicked element stands for from its data-menu attributes. */
function targetOf(element: Element | null): Target | null {
  const host = element?.closest<HTMLElement>("[data-menu]");
  if (!host) return null;
  const { menu, menuId, menuKey, menuSlug, menuTitle, menuArchived } = host.dataset;
  if (!menuId) return null;
  if (menu === "issue" && menuKey) return { kind: "issue", id: menuId, key: menuKey, archived: menuArchived === "true" };
  if (menu === "page" && menuSlug) return { kind: "page", id: menuId, slug: menuSlug, title: menuTitle ?? "Page", archived: menuArchived === "true" };
  return null;
}

/**
 * Right-click menus on board cards, issue rows and pages (C19). One menu for the whole shell:
 * anything marked with data-menu gets it, from the mouse or from the keyboard's menu key or Shift+F10.
 */
export function ContextMenu({ slug, meId, statuses }: { slug: string; meId: string | null; statuses: { id: string; name: string }[] }) {
  const [open, setOpen] = useState<{ target: Target; x: number; y: number; panel: "main" | "status" | "priority"; returnTo: HTMLElement | null } | null>(null);
  const menu = useRef<HTMLDivElement>(null);
  // A right-click scrolls the card into view, and that scroll used to close the
  // menu in the same moment it opened. Ignore scroll for a beat after opening.
  const openedAt = useRef(0);
  const router = useRouter();
  const t = useT();
  const { run } = useAction();
  const base = `/w/${slug}`;

  useEffect(() => {
    function onContext(event: MouseEvent) {
      const target = targetOf(event.target as Element);
      if (!target) return;
      // Leave text fields alone so copy and paste still work there.
      if ((event.target as HTMLElement).closest("input, textarea, [contenteditable='true']")) return;
      event.preventDefault();
      openedAt.current = Date.now();
      const host = (event.target as Element).closest<HTMLElement>("[data-menu]")!;
      let { clientX: x, clientY: y } = event;
      // From the keyboard the pointer is nowhere useful, so open beside the element.
      if (x === 0 && y === 0) {
        const box = host.getBoundingClientRect();
        x = box.left + 12;
        y = box.top + Math.min(box.height, 28);
      }
      setOpen({ target, x, y, panel: "main", returnTo: host });
    }
    // Shift+F10 and the menu key, handled here so they work the same in every browser (and on a Mac).
    function onKey(event: KeyboardEvent) {
      if (!(event.key === "ContextMenu" || (event.shiftKey && event.key === "F10"))) return;
      const focused = document.activeElement as HTMLElement | null;
      const target = targetOf(focused);
      if (!focused || !target) return;
      event.preventDefault();
      openedAt.current = Date.now();
      const host = focused.closest<HTMLElement>("[data-menu]")!;
      const box = host.getBoundingClientRect();
      setOpen({ target, x: box.left + 12, y: box.top + Math.min(box.height, 28), panel: "main", returnTo: host });
    }
    document.addEventListener("contextmenu", onContext);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("contextmenu", onContext);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const node = menu.current;
    node?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
    // Keep the menu on screen.
    if (node) {
      const box = node.getBoundingClientRect();
      const x = Math.min(open.x, window.innerWidth - box.width - 8);
      const y = Math.min(open.y, window.innerHeight - box.height - 8);
      if (x !== open.x || y !== open.y) setOpen({ ...open, x: Math.max(8, x), y: Math.max(8, y) });
    }
    function onDown(event: PointerEvent) {
      if (!menu.current?.contains(event.target as Node)) setOpen(null);
    }
    function onScroll() {
      if (Date.now() - openedAt.current < 500) return;
      setOpen(null);
    }
    document.addEventListener("pointerdown", onDown);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onScroll);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onScroll);
    };
  }, [open]);

  if (!open) return null;
  const { target, panel } = open;

  function close(refocus = true) {
    const back = open?.returnTo;
    setOpen(null);
    if (refocus && back?.isConnected) back.focus();
  }

  async function copy(text: string, what: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast({ message: `${what} copied.`, tone: "success" });
    } catch {
      toast({ message: "Couldn't copy. Try again.", tone: "error" });
    }
  }

  let items: Item[];
  let title: string;
  if (target.kind === "issue") {
    const href = `${base}/issues/${target.key}`;
    title = target.key;
    if (panel === "status") {
      items = statuses.map((status) => ({ label: status.name, act: () => run(() => updateIssueField(slug, target.id, "statusId", status.id), `${target.key} moved to ${status.name}.`) }));
    } else if (panel === "priority") {
      items = priorities.map(([value, label]) => ({ label, act: () => run(() => updateIssueField(slug, target.id, "priority", value), `${target.key} priority: ${label}.`) }));
    } else {
      items = [
        { label: "Open", icon: "arrow-right", act: () => router.push(href) },
        { label: "Status", icon: "board", next: "status" },
        { label: "Priority", icon: "flag", next: "priority" },
        ...(meId ? [{ label: "Assign to me", icon: "users" as IconName, act: () => run(() => updateIssueField(slug, target.id, "assigneeId", meId), `${target.key} is yours.`) }] : []),
        { label: "Copy key", icon: "copy", act: () => copy(target.key, "Key") },
        { label: "Copy link", icon: "link", act: () => copy(`${window.location.origin}${href}`, "Link") },
        {
          label: target.archived ? "Restore" : "Archive",
          icon: target.archived ? "history" : "folder",
          act: () => run(() => setArchived(slug, [target.id], !target.archived), target.archived ? `${target.key} restored.` : `${target.key} archived.`),
        },
        // The Trash keeps it for 30 days, so this doesn't need a second "are you sure".
        { label: "Move to Trash", icon: "trash", danger: true, act: () => run(() => deleteIssues(slug, [target.id]), `${target.key} moved to the Trash.`) },
      ];
    }
  } else {
    const href = `${base}/pages/${target.slug}`;
    title = target.title;
    items = [
      { label: "Open", icon: "arrow-right", act: () => router.push(href) },
      { label: "Copy link", icon: "link", act: () => copy(`${window.location.origin}${href}`, "Link") },
      {
        label: target.archived ? "Restore" : "Archive",
        icon: target.archived ? "history" : "folder",
        act: () => run(() => setPageArchived(slug, target.id, !target.archived), target.archived ? `“${target.title}” restored.` : `“${target.title}” archived.`),
      },
      { label: "Move to Trash", icon: "trash", danger: true, act: () => run(() => trashPage(slug, target.id), `“${target.title}” moved to the Trash.`) },
    ];
  }

  function onKey(event: React.KeyboardEvent) {
    const all = [...(menu.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];
    const at = all.indexOf(document.activeElement as HTMLElement);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      all[(at + step + all.length) % all.length]?.focus();
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      all[event.key === "Home" ? 0 : all.length - 1]?.focus();
    } else if (event.key === "Escape") {
      event.preventDefault();
      if (panel !== "main") setOpen({ ...open!, panel: "main" });
      else close();
    } else if (event.key === "ArrowLeft" && panel !== "main") {
      event.preventDefault();
      setOpen({ ...open!, panel: "main" });
    } else if (event.key === "Tab") {
      event.preventDefault();
      close();
    }
  }

  return (
    <div
      ref={menu}
      className="context-menu"
      role="menu"
      aria-label={t(panel === "status" ? "Move {name} to" : panel === "priority" ? "Priority for {name}" : "Actions for {name}", { name: title })}
      style={{ left: open.x, top: open.y }}
      onKeyDown={onKey}
    >
      <p className="context-menu-title" aria-hidden="true">
        {panel === "main" ? title : t(panel === "status" ? "Status" : "Priority")}
      </p>
      {panel !== "main" ? (
        <button type="button" role="menuitem" className="context-menu-back" onClick={() => setOpen({ ...open, panel: "main" })}>
          <Icon name="chevron-left" size={14} />
          {t("Back")}
        </button>
      ) : null}
      {items.map((item) => (
        <button
          key={item.label}
          type="button"
          role="menuitem"
          aria-haspopup={item.next ? "menu" : undefined}
          data-danger={item.danger || undefined}
          onClick={() => {
            if (item.next) {
              setOpen({ ...open, panel: item.next });
              return;
            }
            close(!item.danger);
            void item.act?.();
          }}
          onKeyDown={(event) => {
            if (item.next && event.key === "ArrowRight") {
              event.preventDefault();
              setOpen({ ...open, panel: item.next });
            }
          }}
        >
          {item.icon ? <Icon name={item.icon} size={14} /> : <span className="context-menu-gap" aria-hidden="true" />}
          {t(item.label)}
          {item.next ? <Icon name="chevron-right" size={14} /> : null}
        </button>
      ))}
    </div>
  );
}

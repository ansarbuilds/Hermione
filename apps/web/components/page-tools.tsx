"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { addComment } from "@/app/w/[workspace]/issues/work-actions";
import { deletePage, deletePageTemplate, restorePageVersion, savePageTemplate, setPageArchived, setPageLook, setPageMeta } from "@/app/w/[workspace]/pages/actions";
import { inTauri, tauriCommands } from "@hermione/core/tauri";
import { TextFileButton } from "./file-links";
import { Icon } from "./icons";
import { toast } from "./toaster";
import { useAction } from "./use-action";

export const covers: Record<string, string> = {
  aurora: "linear-gradient(120deg, #6366f1 0%, #8b5cf6 40%, #ec4899 100%)",
  ocean: "linear-gradient(120deg, #0ea5e9 0%, #6366f1 100%)",
  meadow: "linear-gradient(120deg, #10b981 0%, #84cc16 100%)",
  sunset: "linear-gradient(120deg, #f97316 0%, #ef4444 50%, #ec4899 100%)",
  dusk: "linear-gradient(120deg, #1e1b4b 0%, #4c1d95 60%, #7c3aed 100%)",
  sand: "linear-gradient(120deg, #fde68a 0%, #fca5a5 100%)",
  mint: "linear-gradient(120deg, #99f6e4 0%, #a5b4fc 100%)",
  graphite: "linear-gradient(120deg, #334155 0%, #0f172a 100%)",
};

const icons = ["📄", "📘", "🧭", "🎯", "⚖️", "🗓️", "🔁", "🚀", "🧪", "🛠️", "📐", "🧱", "💡", "📊", "🔒", "🌱", "⭐", "🧩", "📝", "🏁"];

export function PageLook({ slug, pageId, icon, cover, editable }: { slug: string; pageId: string; icon: string | null; cover: string | null; editable: boolean }) {
  const { run } = useAction();
  const [open, setOpen] = useState<"icon" | "cover" | null>(null);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(null);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  return (
    <div className="page-look" ref={root}>
      {cover && covers[cover] ? <div className="page-cover" style={{ background: covers[cover] }} aria-hidden="true" /> : null}
      <div className="page-look-row" data-has-cover={Boolean(cover && covers[cover])}>
        {icon ? (
          <button type="button" className="page-icon" disabled={!editable} onClick={() => setOpen(open === "icon" ? null : "icon")} aria-label="Change page icon">
            {icon}
          </button>
        ) : null}
        {editable ? (
          <span className="page-look-tools">
            {!icon ? (
              <button type="button" className="text-button" onClick={() => setOpen("icon")}>
                <Icon name="sparkles" size={13} /> Add icon
              </button>
            ) : null}
            <button type="button" className="text-button" onClick={() => setOpen(open === "cover" ? null : "cover")}>
              <Icon name="palette" size={13} /> {cover ? "Change cover" : "Add cover"}
            </button>
          </span>
        ) : null}
      </div>
      {open === "icon" ? (
        <div className="look-pop" role="dialog" aria-label="Pick an icon">
          <div className="icon-grid">
            {icons.map((item) => (
              <button key={item} type="button" onClick={() => { setOpen(null); void run(() => setPageLook(slug, pageId, { icon: item })); }} aria-label={`Use ${item}`}>
                {item}
              </button>
            ))}
          </div>
          {icon ? (
            <button type="button" className="text-button" onClick={() => { setOpen(null); void run(() => setPageLook(slug, pageId, { icon: null })); }}>
              Remove icon
            </button>
          ) : null}
        </div>
      ) : null}
      {open === "cover" ? (
        <div className="look-pop" role="dialog" aria-label="Pick a cover">
          <div className="cover-grid">
            {Object.entries(covers).map(([name, background]) => (
              <button key={name} type="button" style={{ background }} aria-label={`Use the ${name} cover`} aria-pressed={cover === name} onClick={() => { setOpen(null); void run(() => setPageLook(slug, pageId, { cover: name })); }} />
            ))}
          </div>
          {cover ? (
            <button type="button" className="text-button" onClick={() => { setOpen(null); void run(() => setPageLook(slug, pageId, { cover: null })); }}>
              Remove cover
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function PageMenu({ slug, pageId, archived, hasChildren }: { slug: string; pageId: string; archived: boolean; hasChildren: boolean }) {
  const { run } = useAction();
  const [confirm, setConfirm] = useState(false);
  return (
    <>
      <button type="button" className="button button-ghost" onClick={() => run(() => setPageArchived(slug, pageId, !archived), archived ? "Page restored." : "Page archived.")}>
        <Icon name={archived ? "history" : "folder"} size={15} />
        {archived ? "Restore" : "Archive"}
      </button>
      {confirm ? (
        <span className="confirm">
          Move to the Trash for 30 days?{hasChildren ? " Subpages move up a level." : ""}
          <button type="button" className="button button-sm button-danger" onClick={() => run(() => deletePage(slug, pageId))}>
            Delete
          </button>
          <button type="button" className="button button-sm button-ghost" onClick={() => setConfirm(false)}>Keep</button>
        </span>
      ) : (
        <button type="button" className="button button-ghost danger-text" onClick={() => setConfirm(true)}>
          Delete
        </button>
      )}
    </>
  );
}

/** A page's labels and, for its author, the Private switch (C35). */
export function PageMeta({ slug, pageId, labels, isPrivate, isAuthor, editable }: { slug: string; pageId: string; labels: string[]; isPrivate: boolean; isAuthor: boolean; editable: boolean }) {
  const { run, pending } = useAction();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(labels.join(", "));
  const [priv, setPriv] = useState(isPrivate);
  useEffect(() => setPriv(isPrivate), [isPrivate]);
  return (
    <div className="page-meta">
      {priv ? (
        <span className="private-badge">
          <Icon name="shield" size={11} /> Private, only you can see it
        </span>
      ) : null}
      {!editing
        ? labels.map((label) => (
            <Link key={label} className="page-label" href={`/w/${slug}/pages?label=${encodeURIComponent(label)}`}>
              #{label}
            </Link>
          ))
        : null}
      {editable && editing ? (
        <form
          className="page-meta-form"
          onSubmit={async (event) => {
            event.preventDefault();
            const ok = await run(() => setPageMeta(slug, pageId, { labels: text.split(",").map((item) => item.trim()).filter(Boolean) }), "Labels saved.");
            if (ok) setEditing(false);
          }}
        >
          <input type="text" autoFocus value={text} onChange={(event) => setText(event.target.value)} aria-label="Page labels, separated by commas" placeholder="design, onboarding" />
          <button type="submit" className="button button-sm" disabled={pending}>
            Save
          </button>
          <button type="button" className="button button-sm button-ghost" onClick={() => setEditing(false)}>
            Cancel
          </button>
        </form>
      ) : editable ? (
        <button type="button" className="text-button" onClick={() => setEditing(true)}>
          {labels.length ? "Edit labels" : "Add labels"}
        </button>
      ) : null}
      {isAuthor && editable ? (
        <label className="check">
          <input
            type="checkbox"
            checked={priv}
            onChange={async (event) => {
              const next = event.target.checked;
              setPriv(next);
              const ok = await run(() => setPageMeta(slug, pageId, { private: next }), next ? "Only you can see this page now." : "The page is shared with the project again.");
              if (!ok) setPriv(!next);
            }}
          />
          Private
        </label>
      ) : null}
    </div>
  );
}

/** A file name from a page title: "Design principles.md". */
export const pageFileName = (title: string, ext: string) => `${title.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "Page"}.${ext}`;

/** Export a page (C36): its Markdown as a file, or the print dialog, where "Save as PDF" is. */
export function PageExport({ title, body }: { title: string; body: string }) {
  async function print() {
    try {
      // The desktop window ignores window.print(); Rust opens the dialog there.
      if (inTauri()) await tauriCommands.printPage();
      else window.print();
    } catch (error) {
      toast({ message: error instanceof Error ? error.message : "Couldn't open the print dialog.", tone: "error" });
    }
  }
  return (
    <details className="page-export">
      <summary className="button button-ghost">
        <Icon name="download" size={15} />
        Export
      </summary>
      {/* Close the menu once something is picked. */}
      <div className="page-export-menu" onClickCapture={(event) => void ((event.currentTarget.closest("details") as HTMLDetailsElement).open = false)}>
        <TextFileButton name={pageFileName(title, "md")} type="text/markdown" make={async () => `# ${title}\n\n${body.trim()}\n`} className="text-button">
          Markdown file (.md)
        </TextFileButton>
        <button type="button" className="text-button" onClick={() => void print()}>
          PDF (print, then Save as PDF)
        </button>
      </div>
    </details>
  );
}

/** "Save as template" (C34): keeps this page's text so new pages can start from it. */
export function SaveAsTemplate({ slug, title, body, icon }: { slug: string; title: string; body: string; icon: string | null }) {
  const { run, pending } = useAction();
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState(title);
  if (!naming) {
    return (
      <button type="button" className="button button-ghost" onClick={() => setNaming(true)}>
        <Icon name="copy" size={15} />
        Save as template
      </button>
    );
  }
  return (
    <form
      className="confirm template-form"
      onSubmit={async (event) => {
        event.preventDefault();
        const ok = await run(() => savePageTemplate(slug, { name, icon: icon ?? undefined, title, body }), `Saved “${name.trim()}” as a template.`);
        if (ok) setNaming(false);
      }}
    >
      <input autoFocus value={name} onChange={(event) => setName(event.target.value)} aria-label="Template name" maxLength={80} required />
      <button type="submit" className="button button-sm" disabled={pending}>
        Save
      </button>
      <button type="button" className="button button-sm button-ghost" onClick={() => setNaming(false)}>
        Cancel
      </button>
    </form>
  );
}

/** Remove a saved template from the gallery (C34). */
export function DeleteTemplate({ slug, id, name }: { slug: string; id: string; name: string }) {
  const { run } = useAction();
  return (
    <button type="button" className="template-delete" aria-label={`Delete the template ${name}`} title="Delete template" onClick={() => run(() => deletePageTemplate(slug, id), `Template “${name}” removed.`)}>
      <Icon name="trash" size={14} />
    </button>
  );
}

export function RestoreVersion({ slug, pageId, version }: { slug: string; pageId: string; version: number }) {
  const { run } = useAction();
  const router = useRouter();
  return (
    <button
      type="button"
      className="button button-sm"
      onClick={async () => {
        const result = await run(() => restorePageVersion(slug, pageId, version), `Version ${version} is now current.`);
        if (result && "ok" in result && result.ok) router.push(`/w/${slug}/pages/${result.value}`);
      }}
    >
      <Icon name="history" size={14} /> Restore this version
    </button>
  );
}

/** Select text in the page to comment on it. */
export function InlineCommenter({ slug, pageId, canComment }: { slug: string; pageId: string; canComment: boolean }) {
  const [anchor, setAnchor] = useState<{ text: string; top: number; left: number } | null>(null);
  const [writing, setWriting] = useState(false);
  const [body, setBody] = useState("");
  const { run } = useAction();

  useEffect(() => {
    if (!canComment) return;
    function onUp() {
      if (writing) return;
      const selection = window.getSelection();
      const text = selection?.toString().trim() ?? "";
      const node = selection?.anchorNode instanceof Element ? selection.anchorNode : selection?.anchorNode?.parentElement;
      if (!text || text.length < 3 || !node?.closest("[data-commentable]")) {
        setAnchor(null);
        return;
      }
      const rect = selection!.getRangeAt(0).getBoundingClientRect();
      setAnchor({ text: text.slice(0, 280), top: Math.max(8, rect.top - 44), left: rect.left + rect.width / 2 });
    }
    document.addEventListener("mouseup", onUp);
    return () => document.removeEventListener("mouseup", onUp);
  }, [canComment, writing]);

  if (!anchor) return null;
  return (
    <div className="inline-commenter" style={{ top: anchor.top, left: anchor.left }} data-writing={writing}>
      {writing ? (
        <form
          onSubmit={async (event) => {
            event.preventDefault();
            const ok = await run(() => addComment(slug, "page", pageId, body, anchor.text), "Comment added.");
            if (ok) {
              setBody("");
              setWriting(false);
              setAnchor(null);
              window.getSelection()?.removeAllRanges();
            }
          }}
        >
          <blockquote>{anchor.text}</blockquote>
          <textarea autoFocus value={body} onChange={(event) => setBody(event.target.value)} rows={3} placeholder="Comment on this passage" aria-label="Comment on the selected text" />
          <div className="composer-actions">
            <button type="button" className="button button-sm button-ghost" onClick={() => { setWriting(false); setAnchor(null); }}>Cancel</button>
            <button type="submit" className="button button-sm" disabled={!body.trim()}>Comment</button>
          </div>
        </form>
      ) : (
        <button type="button" className="button button-sm" onMouseDown={(event) => event.preventDefault()} onClick={() => setWriting(true)}>
          <Icon name="message" size={14} /> Comment
        </button>
      )}
    </div>
  );
}

/** The page's headings, highlighting the one in view. */
export function TableOfContents({ items }: { items: { level: 1 | 2 | 3; text: string; id: string }[] }) {
  const [active, setActive] = useState(items[0]?.id);
  useEffect(() => {
    const targets = items.map((item) => document.getElementById(item.id)).filter((el): el is HTMLElement => Boolean(el));
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((entry) => entry.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setActive(visible[0].target.id);
      },
      { rootMargin: "0px 0px -70% 0px" },
    );
    targets.forEach((target) => observer.observe(target));
    return () => observer.disconnect();
  }, [items]);
  return (
    <nav className="toc" aria-label="On this page">
      <p>On this page</p>
      <ul>
        {items.map((item) => (
          <li key={item.id} data-level={item.level}>
            <a href={`#${item.id}`} aria-current={active === item.id ? "location" : undefined}>
              {item.text.replace(/[*_`]/g, "")}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

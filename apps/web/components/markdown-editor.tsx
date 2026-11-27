"use client";

import { keyCaps, keyText, useApple } from "@/lib/platform";
import { useRef, useState } from "react";
import { Avatar } from "./avatar";
import { Icon, type IconName } from "./icons";
import { Markdown } from "./markdown";

type Command = { id: string; label: string; hint: string; icon: IconName; insert: string; caret?: number };

// Blocks the / menu can insert. `caret` is where the cursor lands, counted from the start of `insert`.
const commands: Command[] = [
  { id: "h2", label: "Heading", hint: "Big section heading", icon: "type", insert: "## ", caret: 3 },
  { id: "h3", label: "Subheading", hint: "Smaller heading", icon: "type", insert: "### ", caret: 4 },
  { id: "list", label: "Bulleted list", hint: "A simple list", icon: "backlog", insert: "- ", caret: 2 },
  { id: "numbered", label: "Numbered list", hint: "Steps in order", icon: "hash", insert: "1. ", caret: 3 },
  { id: "task", label: "To-do list", hint: "Checkboxes", icon: "check", insert: "- [ ] ", caret: 6 },
  { id: "quote", label: "Quote", hint: "Call out a passage", icon: "message", insert: "> ", caret: 2 },
  { id: "code", label: "Code block", hint: "Monospaced block", icon: "command", insert: "```\n\n```", caret: 4 },
  { id: "diagram", label: "Diagram", hint: "A flowchart or sequence diagram (Mermaid)", icon: "layers", insert: "```mermaid\nflowchart LR\n  A[Start] --> B{Decide}\n  B -->|yes| C[Do it]\n  B -->|no| D[Skip]\n```", caret: 25 },
  { id: "issues", label: "Issue list", hint: "A live list, e.g. is:open label:web", icon: "issues", insert: "/issues is:open ", caret: 16 },
  { id: "table", label: "Table", hint: "Rows and columns", icon: "layers", insert: "| Column | Column |\n| --- | --- |\n|  |  |", caret: 2 },
  { id: "divider", label: "Divider", hint: "A horizontal rule", icon: "backlog", insert: "---\n", caret: 4 },
  { id: "image", label: "Image", hint: "From a link", icon: "file", insert: "![description](https://)", caret: 2 },
  { id: "link", label: "Link", hint: "Text that goes somewhere", icon: "link", insert: "[text](https://)", caret: 1 },
];

/**
 * A Markdown textarea with Write, Visual and Preview tabs (or both side by side),
 * Visual (C18) shows the text formatted and edits one block's Markdown in place, so
 * the Markdown underneath never changes behind your back.
 * a formatting toolbar, ⌘B/⌘I/⌘K, and a / menu at the start of a line.
 * Works inside a form (pass `name`) or controlled (`value` + `onChange`).
 */
export function MarkdownEditor({
  name,
  defaultValue = "",
  value,
  onChange,
  placeholder = "Write in Markdown, or type / for blocks.",
  rows = 10,
  label,
  allowSplit = false,
  autoFocus,
  onKeyDown,
  id,
  people = [],
  onFiles,
}: {
  name?: string;
  defaultValue?: string;
  value?: string;
  onChange?: (value: string) => void;
  placeholder?: string;
  rows?: number;
  label: string;
  allowSplit?: boolean;
  autoFocus?: boolean;
  onKeyDown?: (event: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  id?: string;
  /** People for @mention suggestions. */
  people?: { handle: string; name: string }[];
  /** Saves pasted or dropped files as attachments and gives back their ids (C4). */
  onFiles?: (files: File[]) => Promise<{ id: string; name: string; contentType: string }[]>;
}) {
  const [inner, setInner] = useState(defaultValue);
  const apple = useApple();
  const [uploading, setUploading] = useState(0);
  const full = value ?? inner;
  const [mode, setMode] = useState<"write" | "visual" | "preview" | "split">(() => {
    try {
      return localStorage.getItem(modeKey) === "visual" ? "visual" : "write";
    } catch {
      return "write";
    }
  });
  // Visual mode: the block being edited sits between these two fixed parts of the text.
  const [edit, setEdit] = useState<{ before: string; after: string } | null>(null);
  const text = edit && mode === "visual" ? full.slice(edit.before.length, full.length - edit.after.length) : full;
  const [slash, setSlash] = useState<{ start: number; query: string; active: number } | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const [mention, setMention] = useState<{ start: number; query: string; active: number } | null>(null);
  const matches = mention
    ? people.filter((person) => person.handle.toLowerCase().startsWith(mention.query.toLowerCase()) || person.name.toLowerCase().includes(mention.query.toLowerCase())).slice(0, 6)
    : [];

  function applyMention(person: { handle: string }) {
    if (!mention) return;
    const end = area.current ? area.current.selectionStart : mention.start + 1 + mention.query.length;
    const next = text.slice(0, mention.start) + `@${person.handle} ` + text.slice(end);
    setMention(null);
    update(next, mention.start + person.handle.length + 2);
  }

  function setAll(next: string) {
    if (value === undefined) setInner(next);
    onChange?.(next);
  }

  /** `next` replaces what the textarea holds: the whole text, or in Visual mode the block being edited. */
  function update(next: string, caretStart?: number, caretEnd?: number) {
    setAll(edit && mode === "visual" ? edit.before + next + edit.after : next);
    if (caretStart !== undefined) {
      requestAnimationFrame(() => {
        area.current?.focus();
        area.current?.setSelectionRange(caretStart, caretEnd ?? caretStart);
      });
    }
  }

  /** Paste or drop files: each is saved as an attachment and linked where the caret is. */
  async function addFiles(files: File[]) {
    if (!onFiles || files.length === 0) return;
    const el = area.current;
    const at = el ? el.selectionStart : text.length;
    setUploading((count) => count + files.length);
    try {
      const saved = await onFiles(files);
      const links = saved.map((file) => (file.contentType.startsWith("image/") ? `![${file.name}](attachment:${file.id})` : `[${file.name}](attachment:${file.id})`)).join("\n");
      const current = area.current?.value ?? text;
      const before = current.slice(0, at);
      const insert = `${before && !before.endsWith("\n") ? "\n" : ""}${links}\n`;
      update(before + insert + current.slice(at), at + insert.length);
    } catch (error) {
      const { toast } = await import("./toaster");
      toast({ message: error instanceof Error ? error.message : "Couldn't add the file.", tone: "error" });
    } finally {
      setUploading((count) => Math.max(0, count - files.length));
    }
  }

  /** Wrap the selection in `before`/`after`, or insert a placeholder when nothing is selected. */
  function wrap(before: string, after = before, placeholderText = "text") {
    const el = area.current;
    if (!el) return;
    const { selectionStart: s, selectionEnd: e } = el;
    const selected = text.slice(s, e) || placeholderText;
    const next = text.slice(0, s) + before + selected + after + text.slice(e);
    update(next, s + before.length, s + before.length + selected.length);
  }

  /** Prefix every selected line (lists, quotes, headings). */
  function prefix(mark: string) {
    const el = area.current;
    if (!el) return;
    const s = text.lastIndexOf("\n", el.selectionStart - 1) + 1;
    const e = el.selectionEnd;
    const block = text.slice(s, e) || "";
    const lines = block.split("\n").map((line, i) => (mark === "1. " ? `${i + 1}. ` : mark) + line);
    const next = text.slice(0, s) + lines.join("\n") + text.slice(e);
    update(next, s + lines.join("\n").length);
  }

  const filtered = slash ? commands.filter((command) => command.label.toLowerCase().includes(slash.query.toLowerCase())) : [];

  function applyCommand(command: Command) {
    if (!slash) return;
    const el = area.current;
    const end = el ? el.selectionStart : slash.start + 1 + slash.query.length;
    const next = text.slice(0, slash.start) + command.insert + text.slice(end);
    setSlash(null);
    update(next, slash.start + (command.caret ?? command.insert.length));
  }

  const tools: { label: string; icon: IconName | null; text?: string; run: () => void }[] = [
    { label: keyText("Bold (⌘B)", apple), icon: null, text: "B", run: () => wrap("**") },
    { label: keyText("Italic (⌘I)", apple), icon: null, text: "I", run: () => wrap("*") },
    { label: "Strikethrough", icon: null, text: "S", run: () => wrap("~~") },
    { label: "Heading", icon: "type", run: () => prefix("## ") },
    { label: "Bulleted list", icon: "backlog", run: () => prefix("- ") },
    { label: "To-do list", icon: "check", run: () => prefix("- [ ] ") },
    { label: "Quote", icon: "message", run: () => prefix("> ") },
    { label: "Code", icon: "command", run: () => wrap("`", "`", "code") },
    { label: keyText("Link (⌘K)", apple), icon: "link", run: () => wrap("[", "](https://)", "link text") },
  ];

  function choose(next: typeof mode) {
    setMode(next);
    setEdit(null);
    if (next === "write" || next === "visual") {
      try {
        localStorage.setItem(modeKey, next);
      } catch {
        // Remembering the choice is a convenience.
      }
    }
  }

  /** Start editing the block at [start, end) of the whole text. */
  function open(start: number, end: number) {
    setEdit({ before: full.slice(0, start), after: full.slice(end) });
    requestAnimationFrame(() => {
      area.current?.focus();
      const length = end - start;
      area.current?.setSelectionRange(length, length);
    });
  }

  /** Stop editing; a block left empty takes its blank lines with it. */
  function finish() {
    if (!edit) return;
    if (!text.trim()) {
      const before = edit.before.replace(/\s+$/, "");
      const after = edit.after.replace(/^\s+/, "");
      setAll(before && after ? `${before}\n\n${after}` : before || after);
    }
    setEdit(null);
  }

  function addBlock() {
    const before = full.trim() ? `${full.replace(/\s+$/, "")}\n\n` : "";
    setAll(before);
    setEdit({ before, after: "" });
    requestAnimationFrame(() => area.current?.focus());
  }

  const blocksOf = (source: string, offset: number) =>
    blockRanges(source).map(([start, end], index) => (
      <div
        key={`${offset + start}-${index}`}
        className="md-block"
        onClick={(event) => {
          if ((event.target as Element).closest("a, button, input, summary, details")) return;
          open(offset + start, offset + end);
        }}
      >
        <Markdown source={source.slice(start, end)} />
        <button type="button" className="md-block-edit" aria-label={`Edit block: ${source.slice(start, end).replace(/[#>*_`\-\[\]]/g, "").trim().slice(0, 40)}`} onClick={() => open(offset + start, offset + end)}>
          <Icon name="edit" size={13} />
        </button>
      </div>
    ));

  const visual = mode === "visual";

  return (
    <div className="md-editor" data-mode={mode}>
      <div className="md-tabs">
        <div role="tablist" aria-label={`${label} view`} className="md-tablist">
          {(["write", "visual", "preview", ...(allowSplit ? (["split"] as const) : [])] as const).map((item) => (
            <button key={item} type="button" role="tab" aria-selected={mode === item} onClick={() => choose(item)}>
              {item === "write" ? "Write" : item === "visual" ? "Visual" : item === "preview" ? "Preview" : "Side by side"}
            </button>
          ))}
        </div>
        {mode !== "preview" && (!visual || edit) ? (
          <div className="md-toolbar" role="toolbar" aria-label="Formatting">
            {tools.map((tool) => (
              <button key={tool.label} type="button" title={tool.label} aria-label={tool.label} onMouseDown={(event) => event.preventDefault()} onClick={tool.run}>
                {tool.icon ? <Icon name={tool.icon} size={14} /> : <span className={`md-glyph md-${tool.text}`}>{tool.text}</span>}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      <div className="md-panes">
        {visual && name ? <input type="hidden" name={name} value={full} /> : null}
        {visual ? (
          <div className="md-visual" aria-label={`${label}, visual`} role="group">
            {edit ? blocksOf(edit.before, 0) : blocksOf(full, 0)}
            {edit ? writer() : null}
            {edit ? blocksOf(edit.after, full.length - edit.after.length) : null}
            {!full.trim() && !edit ? <p className="muted md-visual-empty">{placeholder}</p> : null}
            {!edit ? (
              <button type="button" className="text-button md-block-add" onClick={addBlock}>
                <Icon name="plus" size={13} /> Add a block
              </button>
            ) : null}
          </div>
        ) : (
          writer()
        )}
        {mode === "preview" || mode === "split" ? (
          <div className="md-preview" aria-label={`${label} preview`}>
            {text.trim() ? <Markdown source={text} /> : <p className="muted">Nothing to preview yet.</p>}
          </div>
        ) : null}
      </div>
    </div>
  );

  function writer() {
    return (
        <div className="md-write" hidden={mode === "preview"}>
          <textarea
            ref={area}
            id={id}
            name={visual ? undefined : name}
            aria-label={visual ? `${label}, this block` : label}
            rows={visual ? Math.max(2, text.split("\n").length + 1) : rows}
            value={text}
            placeholder={placeholder}
            autoFocus={autoFocus}
            onKeyDown={(event) => {
              if (mention && matches.length) {
                if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                  event.preventDefault();
                  const step = event.key === "ArrowDown" ? 1 : -1;
                  setMention({ ...mention, active: (mention.active + step + matches.length) % matches.length });
                  return;
                }
                if (event.key === "Enter" || event.key === "Tab") {
                  event.preventDefault();
                  applyMention(matches[mention.active] ?? matches[0]!);
                  return;
                }
                if (event.key === "Escape") {
                  event.preventDefault();
                  setMention(null);
                  return;
                }
              }
              if (slash && filtered.length) {
                if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                  event.preventDefault();
                  const step = event.key === "ArrowDown" ? 1 : -1;
                  setSlash({ ...slash, active: (slash.active + step + filtered.length) % filtered.length });
                  return;
                }
                if (event.key === "Enter" || event.key === "Tab") {
                  event.preventDefault();
                  applyCommand(filtered[slash.active] ?? filtered[0]!);
                  return;
                }
              }
              if (slash && event.key === "Escape") {
                event.preventDefault();
                setSlash(null);
                return;
              }
              if (visual && event.key === "Escape") {
                event.preventDefault();
                finish();
                return;
              }
              if (event.metaKey || event.ctrlKey) {
                const key = event.key.toLowerCase();
                if (key === "b") {
                  event.preventDefault();
                  wrap("**");
                  return;
                }
                if (key === "i") {
                  event.preventDefault();
                  wrap("*");
                  return;
                }
                if (key === "k") {
                  event.preventDefault();
                  event.stopPropagation();
                  wrap("[", "](https://)", "link text");
                  return;
                }
              }
              onKeyDown?.(event);
            }}
            onChange={(event) => {
              const next = event.target.value;
              const caret = event.target.selectionStart;
              const lineStart = next.lastIndexOf("\n", caret - 1) + 1;
              const typed = next.slice(lineStart, caret);
              if (/^\/[a-z -]*$/i.test(typed)) setSlash({ start: lineStart, query: typed.slice(1), active: slash?.query === typed.slice(1) ? slash.active : 0 });
              else if (slash) setSlash(null);
              const at = /(^|[\s(])@([a-z0-9_-]{0,32})$/i.exec(next.slice(0, caret));
              if (at && people.length) setMention({ start: caret - at[2]!.length - 1, query: at[2]!, active: 0 });
              else if (mention) setMention(null);
              update(next);
            }}
            onBlur={() =>
              window.setTimeout(() => {
                setSlash(null);
                setMention(null);
                // Leaving the block in Visual mode shows it formatted again.
                if (visual && document.activeElement !== area.current) finish();
              }, 150)
            }
            onPaste={(event) => {
              const files = [...event.clipboardData.files];
              if (!onFiles || files.length === 0) return;
              event.preventDefault();
              void addFiles(files);
            }}
            onDragOver={(event) => {
              if (onFiles && event.dataTransfer.types.includes("Files")) event.preventDefault();
            }}
            onDrop={(event) => {
              const files = [...event.dataTransfer.files];
              if (!onFiles || files.length === 0) return;
              event.preventDefault();
              void addFiles(files);
            }}
          />
          {uploading ? (
            <p className="editor-uploading muted" role="status">
              Adding {uploading} file{uploading === 1 ? "" : "s"}…
            </p>
          ) : null}
          {mention && matches.length ? (
            <ul className="slash-menu mention-menu" role="listbox" aria-label="Mention someone">
              {matches.map((person, index) => (
                <li
                  key={person.handle}
                  role="option"
                  aria-selected={index === mention.active}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseMove={() => setMention({ ...mention, active: index })}
                  onClick={() => applyMention(person)}
                >
                  <Avatar name={person.name} size={26} label="" />
                  <span>
                    <strong>{person.name}</strong>
                    <span className="muted">@{person.handle}</span>
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
          {slash && filtered.length ? (
            <ul className="slash-menu" role="listbox" aria-label="Insert a block">
              {filtered.map((command, index) => (
                <li
                  key={command.id}
                  role="option"
                  aria-selected={index === slash.active}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseMove={() => setSlash({ ...slash, active: index })}
                  onClick={() => applyCommand(command)}
                >
                  <span className="slash-icon"><Icon name={command.icon} size={15} /></span>
                  <span>
                    <strong>{command.label}</strong>
                    <span className="muted">{command.hint}</span>
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
    );
  }
}

const modeKey = "hermione.editor-mode";

/**
 * The top-level blocks of Markdown text as [start, end) ranges: runs of lines
 * between blank lines, with a ``` fence kept whole even when it has blank lines.
 */
export function blockRanges(source: string): [number, number][] {
  const ranges: [number, number][] = [];
  let start = -1;
  let fence = false;
  let at = 0;
  for (const line of source.split("\n")) {
    const end = at + line.length;
    const blank = line.trim() === "";
    if (!fence && blank) {
      if (start >= 0) ranges.push([start, at - 1]);
      start = -1;
    } else {
      if (start < 0) start = at;
      if (line.trimStart().startsWith("```")) fence = !fence;
    }
    at = end + 1;
  }
  if (start >= 0) ranges.push([start, source.length]);
  return ranges;
}

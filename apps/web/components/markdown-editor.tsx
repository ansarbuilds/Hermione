"use client";

import { useState } from "react";
import { Markdown } from "./markdown";

/**
 * A Markdown textarea with Write and Preview tabs, or both side by side.
 * Works inside a form (pass `name`) or controlled (`value` + `onChange`).
 */
export function MarkdownEditor({
  name,
  defaultValue = "",
  value,
  onChange,
  placeholder = "Markdown is supported.",
  rows = 10,
  label,
  allowSplit = false,
  autoFocus,
  onKeyDown,
  id,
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
}) {
  const [inner, setInner] = useState(defaultValue);
  const text = value ?? inner;
  const [mode, setMode] = useState<"write" | "preview" | "split">("write");

  return (
    <div className="md-editor" data-mode={mode}>
      <div className="md-tabs" role="tablist" aria-label={`${label} view`}>
        {(["write", "preview", ...(allowSplit ? (["split"] as const) : [])] as const).map((item) => (
          <button
            key={item}
            type="button"
            role="tab"
            aria-selected={mode === item}
            onClick={() => setMode(item)}
          >
            {item === "write" ? "Write" : item === "preview" ? "Preview" : "Side by side"}
          </button>
        ))}
        <span className="md-hint">Markdown: **bold**, *italic*, [link](url), - [ ] task, | table |</span>
      </div>
      <div className="md-panes">
        <textarea
          id={id}
          name={name}
          aria-label={label}
          rows={rows}
          value={text}
          placeholder={placeholder}
          autoFocus={autoFocus}
          hidden={mode === "preview"}
          onKeyDown={onKeyDown}
          onChange={(event) => {
            if (value === undefined) setInner(event.target.value);
            onChange?.(event.target.value);
          }}
        />
        {mode !== "write" ? (
          <div className="md-preview" aria-label={`${label} preview`}>
            {text.trim() ? <Markdown source={text} /> : <p className="muted">Nothing to preview yet.</p>}
          </div>
        ) : null}
      </div>
    </div>
  );
}

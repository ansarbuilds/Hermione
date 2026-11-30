"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Icon } from "./icons";

export interface SelectOption {
  value: string;
  label: string;
  icon?: React.ReactNode;
  hint?: string;
}

/**
 * A styled listbox that replaces a native <select>. In a form it writes a
 * hidden input named `name`; elsewhere pass `value` and `onChange`.
 */
export function Select({
  name,
  options,
  value,
  defaultValue,
  onChange,
  label,
  trigger,
  align = "start",
  className,
}: {
  name?: string;
  options: SelectOption[];
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  /** Accessible name for the control. */
  label: string;
  /** Replaces the default button face (the ⋯ on a card, for example). */
  trigger?: React.ReactNode;
  align?: "start" | "end";
  className?: string;
}) {
  const [inner, setInner] = useState(defaultValue ?? options[0]?.value ?? "");
  const current = value ?? inner;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const typed = useRef({ text: "", at: 0 });
  const id = useId();
  const selected = options.find((option) => option.value === current);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  useEffect(() => {
    if (open) {
      setActive(Math.max(0, options.findIndex((option) => option.value === current)));
      requestAnimationFrame(() => list.current?.focus());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function choose(next: string) {
    setOpen(false);
    button.current?.focus();
    if (next === current) return;
    if (value === undefined) setInner(next);
    onChange?.(next);
  }

  function onListKey(event: React.KeyboardEvent) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((index) => Math.min(options.length - 1, index + 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => Math.max(0, index - 1));
    } else if (event.key === "Home") {
      event.preventDefault();
      setActive(0);
    } else if (event.key === "End") {
      event.preventDefault();
      setActive(options.length - 1);
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      const option = options[active];
      if (option) choose(option.value);
    } else if (event.key === "Escape" || event.key === "Tab") {
      if (event.key === "Escape") event.preventDefault();
      setOpen(false);
      button.current?.focus();
    } else if (event.key.length === 1) {
      const now = Date.now();
      typed.current = {
        text: (now - typed.current.at < 600 ? typed.current.text : "") + event.key.toLowerCase(),
        at: now,
      };
      const match = options.findIndex((option) => option.label.toLowerCase().startsWith(typed.current.text));
      if (match >= 0) setActive(match);
    }
  }

  return (
    <div className={`select ${trigger ? "select-bare" : ""} ${className ?? ""}`} ref={root} data-open={open}>
      {name ? <input type="hidden" name={name} value={current} /> : null}
      <button
        ref={button}
        type="button"
        className={trigger ? "select-trigger-bare" : "select-trigger"}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-label={trigger ? label : undefined}
        title={trigger ? label : undefined}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        {trigger ?? (
          <>
            {selected?.icon ? (
              <span className="select-icon" aria-hidden="true">
                {selected.icon}
              </span>
            ) : null}
            <span className="sr-only">{label}: </span>
            <span className="select-value">{selected?.label ?? "Choose…"}</span>
            <Icon name="chevron-down" size={14} className="select-caret" />
          </>
        )}
      </button>
      {open ? (
        <ul
          ref={list}
          id={`${id}-list`}
          className="select-list"
          data-align={align}
          role="listbox"
          tabIndex={-1}
          aria-label={label}
          aria-activedescendant={`${id}-opt-${active}`}
          onKeyDown={onListKey}
        >
          {options.map((option, index) => (
            <li
              key={option.value}
              id={`${id}-opt-${index}`}
              role="option"
              aria-selected={option.value === current}
              data-active={index === active}
              onMouseMove={() => setActive(index)}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(option.value)}
            >
              {option.icon ? <span className="select-icon">{option.icon}</span> : null}
              <span className="select-option-label">{option.label}</span>
              {option.hint ? <span className="select-hint">{option.hint}</span> : null}
              {option.value === current ? <Icon name="check" size={14} className="select-check" /> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

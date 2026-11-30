"use client";

import { keyCaps, keyText, useApple } from "@/lib/platform";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ask, confirmSteps, markUndone, redoLast, undoAnswer, type AssistantAnswer } from "@/app/assistant-actions";
import { describe, type PlanStep, type ToolCall } from "@hermione/core/assistant";
import { updateAppearance } from "./appearance";
import { Icon } from "./icons";
import { Markdown } from "./markdown";
import { toast } from "./toaster";

type Message =
  | { role: "user"; text: string }
  | {
      role: "assistant";
      text: string;
      changes: number;
      undone?: boolean;
      confirm?: ToolCall[];
      /** A plan waiting for Apply: each step with whether it's ticked. */
      plan?: (PlanStep & { on: boolean })[];
      /** The request this answers, for the action log when a plan or confirm runs. */
      request?: string;
      logId?: string;
      /** What this answer did, for "same for HER-6" and "oops, I meant…". */
      calls?: ToolCall[];
      /** This answer's own undo step. */
      undo?: string;
      source?: string;
      sources?: { title: string; url: string }[];
      searches?: string[];
    };

const suggestionsFor = (role: string): string[] => {
  const r = role.toLowerCase();
  const common = ["What's assigned to me?", "How's the sprint going?"];
  if (/product|manager|founder|lead/.test(r)) return [...common, "Plan the next sprint with 20 points", "Show high priority bugs"];
  if (/design/.test(r)) return [...common, "Create a task: review the onboarding screens, for me", "Switch to dark mode"];
  if (/engineer|developer|software|data/.test(r)) return [...common, "Create a bug: login fails on Safari, high priority", "Move this to in review"];
  if (/student|writer/.test(r)) return [...common, "Write a page called Reading notes", "Make the text bigger"];
  return [...common, "Create a task: tidy the backlog, due friday", "Make the text bigger"];
};

export function Assistant({ slug, firstName, role }: { slug: string; firstName: string; role: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const apple = useApple();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [text, setText] = useState("");
  const [pending, setPending] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const currentKey = /\/issues\/([A-Z][A-Z0-9]{1,9}-\d+)/.exec(pathname)?.[1] ?? null;
  const pageSlug = /\/pages\/([^/?#]+)/.exec(pathname)?.[1];
  const currentPage = pageSlug && pageSlug !== "new" ? decodeURIComponent(pageSlug) : null;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "j") {
        event.preventDefault();
        setOpen((value) => !value);
      }
      if (event.key === "Escape") setOpen(false);
    };
    const onOpen = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("hermione:assistant", onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("hermione:assistant", onOpen);
    };
  }, []);

  useEffect(() => {
    if (open) requestAnimationFrame(() => input.current?.focus());
  }, [open]);

  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [messages, pending]);

  function runUi(calls: ToolCall[]) {
    for (const call of calls) {
      const a = call.args as Record<string, string>;
      switch (call.tool) {
        case "set_theme":
          updateAppearance({ theme: a.theme as "light" | "dark" | "system" });
          break;
        case "set_accent":
          updateAppearance({ accent: a.accent as "blue" });
          break;
        case "set_density":
          updateAppearance({ density: a.density as "compact" | "comfortable" });
          break;
        case "set_text_size":
          updateAppearance({ text: a.size as "large" });
          break;
        case "toggle_sidebar":
          window.dispatchEvent(new Event("hermione:toggle-sidebar"));
          break;
        case "navigate":
          if (a.issue) router.push(`/w/${slug}/issues/${a.issue.toUpperCase()}`);
          else if (a.pageSlug) router.push(`/w/${slug}/pages/${encodeURIComponent(a.pageSlug)}`);
          else if (a.page) break;
          else if (a.section || a.view === "settings" || a.view === "trash") router.push(`/w/${slug}/settings?section=${a.view === "trash" ? "trash" : (a.section ?? "you")}`);
          else router.push(`/w/${slug}${a.view && a.view !== "home" ? `/${a.view}` : ""}`);
          break;
      }
    }
  }

  function uiSummary(calls: ToolCall[]) {
    return calls
      .map((call) => {
        const a = call.args as Record<string, string>;
        if (call.tool === "set_theme") return `Switched to ${a.theme === "system" ? "your Mac's" : a.theme} theme.`;
        if (call.tool === "set_accent") return "Changed the colour.";
        if (call.tool === "set_density") return `Made it ${a.density}.`;
        if (call.tool === "set_text_size") return `Text is now ${a.size}.`;
        if (call.tool === "toggle_sidebar") return "Toggled the sidebar.";
        if (call.tool === "navigate") {
          if (a.page) return a.pageSlug ? `Opened ${a.page}.` : "";
          if (a.section) return `Opened Settings → ${a.section}.`;
          return `Opened ${a.issue ?? (a.view === "trash" ? "the Trash" : (a.view ?? "home").replace("-", " "))}.`;
        }
        return "";
      })
      .filter(Boolean)
      .join(" ");
  }

  function absorb(answer: AssistantAnswer, request?: string) {
    runUi(answer.ui);
    const reply = [answer.reply, uiSummary(answer.ui)].filter(Boolean).join("\n\n") || "Done.";
    setMessages((current) => [
      ...current,
      {
        role: "assistant",
        text: reply,
        changes: answer.changes,
        confirm: answer.needsConfirm.length ? answer.needsConfirm : undefined,
        plan: answer.plan?.map((step) => ({ ...step, on: true })),
        request,
        logId: answer.logId,
        calls: answer.calls,
        undo: answer.undo,
        source: answer.source,
        sources: answer.sources,
        searches: answer.searches,
      },
    ]);
    if (answer.changes) router.refresh();
  }

  // The turns before the request an answer replies to (that request is messages[index - 1]).
  const historyBefore = (index: number) =>
    messages
      .slice(0, Math.max(0, index - 1))
      .slice(-8)
      .map((message) => ({ role: message.role, content: message.text }));

  function setPlanStep(index: number, step: number, on: boolean) {
    setMessages((current) => current.map((message, i) => (i === index && message.role === "assistant" && message.plan ? { ...message, plan: message.plan.map((item, n) => (n === step ? { ...item, on } : item)) } : message)));
  }

  async function apply(index: number) {
    const message = messages[index];
    if (!message || message.role !== "assistant" || !message.plan) return;
    const calls = message.plan.filter((step) => step.on).map((step) => step.call);
    const left = message.plan.length - calls.length;
    setMessages((current) => current.map((m, i) => (i === index && m.role === "assistant" ? { ...m, plan: undefined, text: `${m.text}\n\n${calls.length ? `Applying ${calls.length} step${calls.length === 1 ? "" : "s"}${left ? `, leaving out ${left}` : ""}.` : "Nothing ticked, so nothing changed."}` } : m)));
    if (!calls.length) return;
    setPending(true);
    const result = await confirmSteps(slug, calls, message.request, historyBefore(index), currentKey, message.source === "model" ? "model" : "builtin");
    setPending(false);
    if (result.ok) absorb(result.value);
    else toast({ message: result.error, tone: "error" });
  }

  async function send(value = text) {
    const request = value.trim();
    if (!request || pending) return;
    setText("");
    const history = messages.slice(-8).map((message) => ({ role: message.role, content: message.text }));
    const lastIndex = messages.length - 1;
    const last = messages[lastIndex];
    const said = request.toLowerCase().replace(/[.!]+$/, "").trim();
    const waiting = last?.role === "assistant" && (last.confirm || last.plan);
    // "Yes" / "cancel" answer the question on screen; "undo" / "redo" act on the last answer.
    if (waiting && /^(y|yes|yep|yeah|sure|ok|okay|confirm|do it|go ahead|yes please|yes do it|ok do it|go for it|apply|apply it)$/.test(said)) {
      setMessages((current) => [...current, { role: "user", text: request }]);
      if (last.plan) void apply(lastIndex);
      else void confirm(lastIndex, last.confirm!);
      return;
    }
    if (waiting && /^(n|no|nope|cancel|stop|don'?t|never ?mind|nvm|forget it|no thanks)$/.test(said)) {
      setMessages((current) => [...current.map((m, i) => (i === lastIndex && m.role === "assistant" ? { ...m, confirm: undefined, plan: undefined } : m)), { role: "user", text: request }, { role: "assistant", text: "Cancelled. Nothing changed.", changes: 0 }]);
      return;
    }
    if (/^(undo|undo (that|it|this|the last (one|change|thing))|take (that|it) back|revert (that|it))$/.test(said)) {
      setMessages((current) => [...current, { role: "user", text: request }]);
      const target = [...messages.keys()].reverse().find((i) => { const m = messages[i]; return m?.role === "assistant" && m.changes > 0 && !m.undone; });
      if (target === undefined) setMessages((current) => [...current, { role: "assistant", text: "There's nothing of mine to undo in this chat.", changes: 0 }]);
      else void undo(target, true);
      return;
    }
    if (/^(redo|redo (that|it)|put (it|that) back)$/.test(said)) {
      setMessages((current) => [...current, { role: "user", text: request }]);
      const result = await redoLast(slug);
      setMessages((current) => [...current, { role: "assistant", text: result.ok && result.value ? "Redone." : "There's nothing to redo.", changes: 0 }]);
      if (result.ok && result.value) router.refresh();
      return;
    }
    const before = [...messages].reverse().find((m) => m.role === "assistant" && m.calls?.length);
    const previous = before?.role === "assistant" ? { calls: before.calls!, undo: before.undone ? null : (before.undo ?? null) } : null;
    setMessages((current) => [...current, { role: "user", text: request }]);
    setPending(true);
    const result = await ask(slug, request, history, { key: currentKey, page: currentPage }, previous);
    setPending(false);
    if (!result.ok) {
      setMessages((current) => [...current, { role: "assistant", text: `⚠️ ${result.error}`, changes: 0 }]);
      return;
    }
    // A correction took back the answer it fixes: show that one as undone, so its Undo isn't offered twice.
    if (result.value.undidPrevious && before) {
      if (before.role === "assistant" && before.logId) void markUndone(before.logId);
      setMessages((current) => current.map((m) => (m === before && m.role === "assistant" ? { ...m, undone: true } : m)));
    }
    absorb(result.value, request);
  }

  async function confirm(index: number, calls: ToolCall[]) {
    const message = messages[index];
    const request = message?.role === "assistant" ? message.request : undefined;
    const source = message?.role === "assistant" && message.source === "model" ? "model" : "builtin";
    setMessages((current) => current.map((message, i) => (i === index && message.role === "assistant" ? { ...message, confirm: undefined } : message)));
    setPending(true);
    const result = await confirmSteps(slug, calls, request, historyBefore(index), currentKey, source);
    setPending(false);
    if (result.ok) absorb(result.value);
    else toast({ message: result.error, tone: "error" });
  }

  /** Undo exactly this answer's changes, and only while nothing has been saved since. */
  async function undo(index: number, fromChat = false) {
    const message = messages[index];
    if (message?.role !== "assistant") return;
    const result = await undoAnswer(slug, message.undo ?? null, message.changes);
    const text = result.ok ? result.value.message : result.error;
    if (result.ok && result.value.state === "undone") {
      if (message.logId) void markUndone(message.logId);
      setMessages((current) => current.map((m, i) => (i === index && m.role === "assistant" ? { ...m, undone: true } : m)));
      router.refresh();
    }
    if (fromChat) setMessages((current) => [...current, { role: "assistant", text, changes: 0 }]);
    else toast(result.ok && result.value.state === "undone" ? text : { message: text, tone: "error" });
  }

  return (
    <>
      {/* The spoken name starts with the visible word, so "click Ask" works in Voice Control (WCAG 2.5.3). */}
      <button type="button" className="assistant-launch" title={keyText("Ask Hermione (⌘J)", apple)} aria-keyshortcuts={apple ? "Meta+J" : "Control+J"} aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        <Icon name="sparkles" size={14} />
        <span>
          Ask<span className="sr-only"> Hermione</span>
        </span>
        <kbd aria-hidden="true">{keyText("⌘J", apple)}</kbd>
      </button>
      {open ? (
        <aside className="assistant" role="dialog" aria-label="Hermione assistant">
          <header className="assistant-head">
            <span className="assistant-mark" aria-hidden="true">
              <Icon name="sparkles" size={15} />
            </span>
            <span>
              <strong>Ask Hermione</strong>
              <span className="muted">Works inside this project only. {keyText("⌘J", apple)} opens and closes it.</span>
            </span>
            <button type="button" className="icon-button" aria-label="Close" onClick={() => setOpen(false)}>
              <Icon name="plus" size={18} style={{ transform: "rotate(45deg)" }} />
            </button>
          </header>
          <div className="assistant-log" ref={list} aria-live="polite">
            {messages.length === 0 ? (
              <div className="assistant-intro">
                <p>
                  Hi {firstName}. Tell me what to do, the way you'd tell a teammate. I can create and change issues (one or many at once), plan sprints, write and search pages, find work, clean up or start fresh, and change how the app looks.
                </p>
                <div className="assistant-suggestions">
                  {suggestionsFor(role).map((item) => (
                    <button key={item} type="button" onClick={() => void send(item)}>
                      {item}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            {messages.map((message, index) =>
              message.role === "user" ? (
                <p key={index} className="bubble user">
                  {message.text}
                </p>
              ) : (
                <div key={index} className="bubble bot">
                  <Markdown source={message.text} />
                  {message.confirm ? (
                    <div className="bubble-actions">
                      <span>{message.confirm.map((call) => describe(call)).join(", ")}?</span>
                      <button
                        type="button"
                        className={`button button-sm${message.confirm.some((call) => ["delete_issues", "clear_project", "delete_page", "delete_release", "delete_sprint", "delete_label", "delete_comment"].includes(call.tool)) ? " button-danger" : ""}`}
                        onClick={() => void confirm(index, message.confirm!)}
                      >
                        {message.confirm.some((call) => call.tool === "clear_project") ? "Yes, clear it" : message.confirm.some((call) => ["delete_issues", "delete_page", "delete_release", "delete_sprint", "delete_label", "delete_comment"].includes(call.tool)) ? "Yes, delete" : "Yes, do it"}
                      </button>
                      <button type="button" className="button button-sm button-ghost" onClick={() => setMessages((current) => current.map((m, i) => (i === index && m.role === "assistant" ? { ...m, confirm: undefined, text: `${m.text}\n\nCancelled.` } : m)))}>
                        Cancel
                      </button>
                    </div>
                  ) : null}
                  {message.plan ? (
                    <div className="assistant-plan">
                      <ol>
                        {message.plan.map((step, n) => (
                          <li key={n}>
                            <label>
                              <input type="checkbox" checked={step.on} onChange={(event) => setPlanStep(index, n, event.target.checked)} />
                              <span>{step.text}</span>
                            </label>
                          </li>
                        ))}
                      </ol>
                      <div className="bubble-actions">
                        <button type="button" className="button button-sm" onClick={() => void apply(index)}>
                          Apply {message.plan.filter((step) => step.on).length} of {message.plan.length}
                        </button>
                        <button type="button" className="button button-sm button-ghost" onClick={() => setMessages((current) => current.map((m, i) => (i === index && m.role === "assistant" ? { ...m, plan: undefined, text: `${m.text}\n\nCancelled. Nothing changed.` } : m)))}>
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : null}
                  {message.changes > 0 ? (
                    <div className="bubble-actions">
                      {message.undone ? (
                        <span className="muted">Undone.</span>
                      ) : (
                        <button type="button" className="text-button" onClick={() => void undo(index)}>
                          <Icon name="history" size={13} /> Undo {message.changes > 1 ? `these ${message.changes} changes` : "this"}
                        </button>
                      )}
                    </div>
                  ) : null}
                  {message.searches?.length ? (
                    <p className="bubble-source">
                      <Icon name="globe" size={12} /> Searched for {message.searches.map((query) => `“${query}”`).join(", ")}
                    </p>
                  ) : null}
                  {message.sources?.length ? (
                    <div className="assistant-sources" aria-label="Sources">
                      {message.sources.filter((item) => item.url.startsWith("https://")).map((item) => (
                        <a key={item.url} href={item.url} target="_blank" rel="noreferrer" title={item.url}>
                          {item.title}
                        </a>
                      ))}
                    </div>
                  ) : null}
                  {message.source === "model" ? <span className="bubble-source">On this Mac</span> : null}
                </div>
              ),
            )}
            {pending ? (
              <p className="bubble bot typing" aria-label="Working">
                <i />
                <i />
                <i />
              </p>
            ) : null}
          </div>
          <form
            className="assistant-input"
            onSubmit={(event) => {
              event.preventDefault();
              void send();
            }}
          >
            <textarea
              ref={input}
              rows={1}
              value={text}
              placeholder={currentKey ? `Ask about ${currentKey}, or anything…` : "Create, move, plan, find…"}
              aria-label="Message the assistant"
              onChange={(event) => setText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  void send();
                }
              }}
            />
            <button type="submit" className="assistant-send" aria-label="Send" disabled={!text.trim() || pending}>
              <Icon name="arrow-right" size={16} strokeWidth={2.4} />
            </button>
          </form>
        </aside>
      ) : null}
    </>
  );
}

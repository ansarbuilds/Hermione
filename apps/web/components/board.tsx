"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { moveIssue, quickCreateIssue, setWipLimit } from "@/app/w/[workspace]/board/actions";
import { bulkUpdate, deleteIssues, deleteView, saveView } from "@/app/w/[workspace]/issues/work-actions";
import { compareRank, rankBetween, type IssueType, type Priority, type SavedView, type Status } from "@hermione/domain";
import { formatDay, priorityLabel, typeLabel } from "@/lib/format";
import { Avatar } from "./avatar";
import { Icon, PriorityIcon, TypeIcon } from "./icons";
import { Select } from "./select";
import { toast } from "./toaster";

export interface BoardCard {
  id: string;
  key: string;
  summary: string;
  type: IssueType;
  priority: Priority;
  storyPoints: number | null;
  statusId: string;
  rank: string;
  assigneeId: string | null;
  assigneeName: string | null;
  labels: string[];
  dueOn: string | null;
  epicId: string | null;
  epicLabel: string | null;
}

export interface BoardColumnModel {
  status: Status;
  issues: BoardCard[];
}

type GroupBy = "none" | "assignee" | "epic";
type Drop = { statusId: string; beforeId: string | null } | null;

const typeOrder: IssueType[] = ["epic", "story", "task", "bug", "subtask"];

function dueState(dueOn: string | null): "overdue" | "soon" | null {
  if (!dueOn) return null;
  const today = new Date().toISOString().slice(0, 10);
  if (dueOn < today) return "overdue";
  const soon = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
  return dueOn <= soon ? "soon" : null;
}

function readCollapsed(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem("hermione-collapsed-columns") ?? "[]") as string[]);
  } catch {
    return new Set();
  }
}

export function Board({
  columns,
  basePath,
  workspaceSlug,
  canSave,
  canManage,
  users,
  meId,
  labelColors = {},
  views = [],
}: {
  /** Saved board filters (C9). */
  views?: SavedView[];
  columns: BoardColumnModel[];
  basePath: string;
  workspaceSlug: string;
  canSave: boolean;
  canManage: boolean;
  users: { id: string; name: string }[];
  meId: string | null;
  labelColors?: Record<string, string>;
}) {
  const router = useRouter();
  const statuses = useMemo(() => columns.map((column) => column.status), [columns]);
  const [cards, setCards] = useState(() => columns.flatMap((column) => column.issues));
  const [drop, setDrop] = useState<Drop>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [settledId, setSettledId] = useState<string | null>(null);
  const [burstId, setBurstId] = useState<string | null>(null);
  const [grab, setGrab] = useState<{ id: string; statusId: string; rank: string; beforeId: string | null } | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [people, setPeople] = useState<Set<string>>(new Set());
  const [types, setTypes] = useState<Set<IssueType>>(new Set());
  const [labelFilter, setLabelFilter] = useState<Set<string>>(new Set());
  const [onlyMine, setOnlyMine] = useState(false);
  const [naming, setNaming] = useState(false);
  const [viewName, setViewName] = useState("");
  // The board's filters as a query string, the form saved views keep.
  const currentView = new URLSearchParams([
    ...[...people].sort().map((id) => ["person", id]),
    ...[...types].sort().map((type) => ["type", type]),
    ...[...labelFilter].sort().map((label) => ["label", label]),
    ...(onlyMine ? [["mine", "1"]] : []),
  ]).toString();
  function applyView(query: string) {
    const params = new URLSearchParams(query);
    setPeople(new Set(params.getAll("person")));
    setTypes(new Set(params.getAll("type") as IssueType[]));
    setLabelFilter(new Set(params.getAll("label")));
    setOnlyMine(params.get("mine") === "1");
  }
  const [groupBy, setGroupBy] = useState<GroupBy>("none");
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [adding, setAdding] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [editingWip, setEditingWip] = useState<string | null>(null);
  // Cards picked with Shift-click, ⌘-click or X, for moving and editing together (C20).
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // Touch "Move to…" bottom sheet (F4) and swipe tracking.
  const [moveSheetCard, setMoveSheetCard] = useState<BoardCard | null>(null);
  const touchStart = useRef<{ id: string; x: number; y: number } | null>(null);
  const timers = useRef<number[]>([]);
  const [, startTransition] = useTransition();

  useEffect(() => {
    setCollapsed(readCollapsed());
    try {
      const saved = localStorage.getItem("hermione-board-group") as GroupBy | null;
      if (saved === "assignee" || saved === "epic") setGroupBy(saved);
    } catch {}
    return () => timers.current.forEach((id) => window.clearTimeout(id));
  }, []);

  useEffect(() => {
    if (!moveSheetCard) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMoveSheetCard(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [moveSheetCard]);

  // The server sends fresh columns after each saved change; re-sync without remounting.
  const remoteSignature = columns
    .map((column) => `${column.status.id}:${column.status.wipLimit ?? ""}:${column.issues.map((issue) => `${issue.id}=${issue.rank}`).join(",")}`)
    .join("|");
  useEffect(() => {
    setCards(columns.flatMap((column) => column.issues));
    setSelected((current) => {
      const ids = new Set(columns.flatMap((column) => column.issues.map((issue) => issue.id)));
      const kept = [...current].filter((id) => ids.has(id));
      return kept.length === current.size ? current : new Set(kept);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remoteSignature]);

  const allLabels = useMemo(() => [...new Set(cards.flatMap((card) => card.labels))].sort(), [cards]);
  const needle = query.trim().toLowerCase();
  const matches = (card: BoardCard) =>
    !needle || card.summary.toLowerCase().includes(needle) || card.key.toLowerCase().includes(needle);
  const visible = (card: BoardCard) =>
    (people.size === 0 || people.has(card.assigneeId ?? "none")) &&
    (types.size === 0 || types.has(card.type)) &&
    (labelFilter.size === 0 || card.labels.some((label) => labelFilter.has(label))) &&
    (!onlyMine || card.assigneeId === meId);
  const filtering = people.size + types.size + labelFilter.size > 0 || onlyMine;

  function later(fn: () => void, ms: number) {
    timers.current.push(window.setTimeout(fn, ms));
  }

  function ordered(statusId: string, list = cards) {
    return list.filter((card) => card.statusId === statusId).sort((a, b) => compareRank(a.rank, b.rank));
  }

  function rankFor(list: BoardCard[], id: string, statusId: string, beforeId: string | null) {
    const column = ordered(statusId, list).filter((card) => card.id !== id);
    const at = beforeId ? Math.max(0, column.findIndex((card) => card.id === beforeId)) : column.length;
    return rankBetween(column[at - 1]?.rank, column[at]?.rank);
  }

  function commit(id: string, statusId: string, beforeId: string | null, origin: { statusId: string; beforeId: string | null }, quiet = false) {
    const card = cards.find((item) => item.id === id);
    if (!card) return;
    const snapshot = cards;
    const target = statuses.find((status) => status.id === statusId);
    setCards((list) =>
      list.map((item) => (item.id === id ? { ...item, statusId, rank: rankFor(list, id, statusId, beforeId) } : item)),
    );
    setSettledId(id);
    later(() => setSettledId((value) => (value === id ? null : value)), 620);
    if (target?.category === "done" && origin.statusId !== statusId) {
      setBurstId(id);
      later(() => setBurstId((value) => (value === id ? null : value)), 900);
    }
    const message = origin.statusId === statusId ? `${card.key} reordered.` : `${card.key} moved to ${target?.name ?? "another column"}.`;
    setAnnouncement(message);
    if (!canSave) return;
    setError(null);
    startTransition(async () => {
      try {
        const result = await moveIssue(workspaceSlug, id, statusId, beforeId);
        if (!result.ok) throw new Error(result.error);
        if (!quiet) {
          toast({
            message,
            action: {
              label: "Undo",
              run: () => commit(id, origin.statusId, origin.beforeId, { statusId, beforeId }, true),
            },
          });
        }
      } catch {
        setCards(snapshot);
        setAnnouncement("");
        setError(`Couldn't save the move for ${card.key}. It has been put back.`);
        toast({ message: `Couldn't save ${card.key}. It has been put back.`, tone: "error" });
      }
    });
  }

  function toggleSelected(id: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      const key = cards.find((card) => card.id === id)?.key;
      setAnnouncement(`${key} ${next.has(id) ? "selected" : "unselected"}. ${next.size} selected.`);
      return next;
    });
  }

  /** Save one change for every selected card, showing it straight away and putting it back if it fails. */
  async function bulkSet(field: "statusId" | "assigneeId" | "priority", value: string, message: string, ids = [...selected]) {
    if (!ids.length || !canSave) return;
    const snapshot = cards;
    const pick = new Set(ids);
    setCards((list) =>
      list.map((card) => {
        if (!pick.has(card.id)) return card;
        if (field === "statusId") return { ...card, statusId: value, rank: card.statusId === value ? card.rank : rankFor(list, card.id, value, null) };
        if (field === "assigneeId") return { ...card, assigneeId: value || null, assigneeName: users.find((user) => user.id === value)?.name ?? null };
        return { ...card, priority: value as Priority };
      }),
    );
    setAnnouncement(message);
    const result = await bulkUpdate(workspaceSlug, ids, field, value).catch(() => null);
    if (!result?.ok) {
      setCards(snapshot);
      toast({ message: result && !result.ok && result.error ? result.error : "Couldn't save that. It has been put back.", tone: "error" });
      return;
    }
    toast({ message, tone: "success" });
    router.refresh();
  }

  async function bulkTrash() {
    const ids = [...selected];
    const result = await deleteIssues(workspaceSlug, ids).catch(() => null);
    if (!result?.ok) {
      toast({ message: "Couldn't move them to the Trash.", tone: "error" });
      return;
    }
    setSelected(new Set());
    toast({ message: `Moved ${ids.length} to the Trash.`, tone: "success" });
    router.refresh();
  }

  function originOf(id: string) {
    const card = cards.find((item) => item.id === id)!;
    const column = ordered(card.statusId);
    const index = column.findIndex((item) => item.id === id);
    return { statusId: card.statusId, beforeId: column[index + 1]?.id ?? null };
  }

  function dropBeforeFromEvent(event: React.DragEvent, statusId: string): string | null {
    const target = (event.target as HTMLElement).closest<HTMLElement>("[data-card-id]");
    if (!target || target.dataset.cardId === draggingId) {
      return drop?.statusId === statusId ? drop.beforeId : null;
    }
    const rect = target.getBoundingClientRect();
    const id = target.dataset.cardId!;
    if (event.clientY < rect.top + rect.height / 2) return id;
    const column = ordered(statusId).filter((card) => card.id !== draggingId);
    const index = column.findIndex((card) => card.id === id);
    return column[index + 1]?.id ?? null;
  }

  // A card that changes column is re-created there; keep keyboard focus on it.
  function refocus(id: string) {
    requestAnimationFrame(() => requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-card-id="${id}"]`)?.focus()));
  }

  // Keyboard moves: Space picks a card up, arrows move it, Space/Enter drops, Escape puts it back.
  function onCardKey(event: React.KeyboardEvent, card: BoardCard) {
    if ((event.target as HTMLElement) !== event.currentTarget) return;
    if (!grab) {
      if (canSave && (event.key === "x" || event.key === "X") && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault();
        toggleSelected(card.id);
        return;
      }
      if (event.key === "Escape" && selected.size) {
        event.preventDefault();
        setSelected(new Set());
        setAnnouncement("Selection cleared.");
        return;
      }
      if (event.key === " ") {
        event.preventDefault();
        setGrab({ id: card.id, statusId: card.statusId, rank: card.rank, beforeId: originOf(card.id).beforeId });
        setAnnouncement(`Picked up ${card.key}. Use the arrow keys to move it, Space to drop, Escape to cancel.`);
      } else if (event.key === "Enter") {
        router.push(`${basePath}/board?peek=${card.key}`, { scroll: false });
      }
      return;
    }
    if (grab.id !== card.id) return;
    const statusIndex = statuses.findIndex((status) => status.id === card.statusId);
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      const next = statuses[statusIndex + (event.key === "ArrowRight" ? 1 : -1)];
      if (!next) return;
      setCards((list) => list.map((item) => (item.id === card.id ? { ...item, statusId: next.id, rank: rankFor(list, card.id, next.id, null) } : item)));
      setAnnouncement(`${card.key} over ${next.name}.`);
      refocus(card.id);
    } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      const column = ordered(card.statusId);
      const index = column.findIndex((item) => item.id === card.id);
      const swap = column[index + (event.key === "ArrowUp" ? -1 : 1)];
      if (!swap) return;
      setCards((list) =>
        list.map((item) =>
          item.id === card.id ? { ...item, rank: swap.rank } : item.id === swap.id ? { ...item, rank: card.rank } : item,
        ),
      );
      setAnnouncement(`${card.key} is now ${event.key === "ArrowUp" ? index : index + 2} of ${column.length}.`);
      refocus(card.id);
    } else if (event.key === " " || event.key === "Enter") {
      event.preventDefault();
      const column = ordered(card.statusId);
      const index = column.findIndex((item) => item.id === card.id);
      const beforeId = column[index + 1]?.id ?? null;
      const origin = { statusId: grab.statusId, beforeId: grab.beforeId };
      setGrab(null);
      if (card.statusId === grab.statusId && card.rank === grab.rank) {
        setAnnouncement(`${card.key} dropped where it was.`);
        return;
      }
      commit(card.id, card.statusId, beforeId, origin);
      requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-card-id="${card.id}"]`)?.focus());
    } else if (event.key === "Escape") {
      event.preventDefault();
      setCards((list) => list.map((item) => (item.id === card.id ? { ...item, statusId: grab.statusId, rank: grab.rank } : item)));
      setGrab(null);
      setAnnouncement(`${card.key} put back.`);
      refocus(card.id);
    }
  }

  function toggle<T>(set: Set<T>, value: T, apply: (next: Set<T>) => void) {
    const next = new Set(set);
    if (next.has(value)) next.delete(value);
    else next.add(value);
    apply(next);
  }

  function toggleCollapsed(statusId: string) {
    toggle(collapsed, statusId, (next) => {
      setCollapsed(next);
      try {
        localStorage.setItem("hermione-collapsed-columns", JSON.stringify([...next]));
      } catch {}
    });
  }

  async function addCard(statusId: string) {
    const text = draft.trim();
    if (!text) return;
    setDraft("");
    try {
      const result = await quickCreateIssue(workspaceSlug, statusId, text);
      if (!result.ok) throw new Error(result.error);
      toast({ message: `${result.value} created.`, tone: "success" });
      router.refresh();
    } catch {
      toast({ message: "Couldn't create the issue.", tone: "error" });
    }
  }

  async function saveWip(statusId: string, value: string) {
    setEditingWip(null);
    const limit = value.trim() === "" ? null : Number(value);
    try {
      const result = await setWipLimit(workspaceSlug, statusId, limit);
      if (!result.ok) throw new Error(result.error);
      router.refresh();
    } catch {
      toast({ message: "Couldn't save the limit.", tone: "error" });
    }
  }

  const lanes: { id: string; label: string; avatar?: string | null }[] =
    groupBy === "assignee"
      ? [
          ...users.filter((user) => cards.some((card) => card.assigneeId === user.id)).map((user) => ({ id: user.id, label: user.name, avatar: user.name })),
          ...(cards.some((card) => !card.assigneeId) ? [{ id: "none", label: "Unassigned", avatar: null }] : []),
        ]
      : groupBy === "epic"
        ? [
            ...[...new Map(cards.filter((card) => card.epicId).map((card) => [card.epicId!, card.epicLabel!])).entries()].map(([id, label]) => ({ id, label })),
            ...(cards.some((card) => !card.epicId) ? [{ id: "none", label: "No epic" }] : []),
          ]
        : [{ id: "all", label: "" }];

  const inLane = (card: BoardCard, lane: string) =>
    groupBy === "none" ? true : groupBy === "assignee" ? (card.assigneeId ?? "none") === lane : (card.epicId ?? "none") === lane;

  function renderCard(card: BoardCard, index: number) {
    const due = dueState(card.dueOn);
    const showDrop = drop && drop.beforeId === card.id && draggingId && draggingId !== card.id;
    return (
      <article
        key={card.id}
        data-card-id={card.id}
        data-menu="issue"
        data-menu-id={card.id}
        data-menu-key={card.key}
        style={{ "--i": index } as React.CSSProperties}
        className={draggingId === card.id ? "card is-dragging" : "card"}
        data-settled={settledId === card.id ? "true" : undefined}
        data-grabbed={grab?.id === card.id ? "true" : undefined}
        data-dim={needle && !matches(card) ? "true" : undefined}
        data-drop-before={showDrop ? "true" : undefined}
        data-selected={selected.has(card.id) || undefined}
        tabIndex={0}
        aria-label={`${card.key} ${card.summary}${selected.has(card.id) ? ", selected" : ""}`}
        aria-describedby="board-keyboard-help"
        draggable={canSave}
        onKeyDown={(event) => onCardKey(event, card)}
        onClickCapture={(event) => {
          if (!canSave) return;
          const target = event.target as HTMLElement;
          if (target.closest(".select")) return;
          // Shift-click anywhere, or ⌘/Ctrl-click off the title (which opens the issue), picks the card.
          const onTitle = Boolean(target.closest(".card-title"));
          if (event.shiftKey || ((event.metaKey || event.ctrlKey) && !onTitle)) {
            event.preventDefault();
            event.stopPropagation();
            toggleSelected(card.id);
          }
        }}
        onDragStart={(event) => {
          if ((event.target as HTMLElement).closest(".select")) {
            event.preventDefault();
            return;
          }
          event.dataTransfer.setData("text/plain", card.id);
          event.dataTransfer.effectAllowed = "move";
          setDraggingId(card.id);
        }}
        onDragEnd={() => {
          setDraggingId(null);
          setDrop(null);
        }}
        onTouchStart={(event) => {
          if (!canSave || event.touches.length !== 1) return;
          const touch = event.touches[0];
          touchStart.current = { id: card.id, x: touch.clientX, y: touch.clientY };
        }}
        onTouchEnd={(event) => {
          if (!canSave || !touchStart.current || touchStart.current.id !== card.id) return;
          const start = touchStart.current;
          touchStart.current = null;
          const touch = event.changedTouches[0];
          if (!touch) return;
          const dx = touch.clientX - start.x;
          const dy = touch.clientY - start.y;
          if (Math.abs(dx) < 76 || Math.abs(dx) < Math.abs(dy) * 1.8) return;
          const index = statuses.findIndex((status) => status.id === card.statusId);
          const next = statuses[index + (dx > 0 ? 1 : -1)];
          if (!next) return;
          commit(card.id, next.id, null, originOf(card.id));
        }}
        onClick={(event) => {
          // The whole card opens the peek; the title link and the move menu
          // keep their own behaviour, and picking cards still needs a key.
          if (event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return;
          const target = event.target as HTMLElement;
          if (target.closest("a, button, input, textarea, select, .select")) return;
          router.push(`${basePath}/board?peek=${card.key}`, { scroll: false });
        }}
      >
        {burstId === card.id ? (
          <span className="burst" aria-hidden="true">
            {Array.from({ length: 12 }, (_, i) => (
              <i key={i} style={{ "--a": `${i * 30}deg` } as React.CSSProperties} />
            ))}
          </span>
        ) : null}
        <div className="card-top">
          <span className="type" data-type={card.type} title={typeLabel[card.type]}>
            <TypeIcon type={card.type} />
            <span className="sr-only">{typeLabel[card.type]}</span>
          </span>
          <span className="mono">{card.key}</span>
          {card.epicLabel && groupBy !== "epic" ? <span className="card-epic">{card.epicLabel}</span> : null}
          <span className="card-grip" aria-hidden="true" />
        </div>
        <Link
          className="card-title"
          draggable={false}
          scroll={false}
          href={`${basePath}/board?peek=${card.key}`}
          onClick={(event) => {
            if (event.metaKey || event.ctrlKey) {
              event.preventDefault();
              router.push(`${basePath}/issues/${card.key}`);
            }
          }}
        >
          {card.summary}
        </Link>
        {card.labels.length > 0 ? (
          <ul className="labels">
            {card.labels.map((label) => (
              <li key={label} style={labelColors[label.toLowerCase()] ? ({ "--label": labelColors[label.toLowerCase()] } as React.CSSProperties) : undefined}>
                {label}
              </li>
            ))}
          </ul>
        ) : null}
        <footer className="card-foot">
          <span className="priority" data-priority={card.priority} title={`${priorityLabel[card.priority]} priority`}>
            <PriorityIcon priority={card.priority} />
            <span className="sr-only">{priorityLabel[card.priority]} priority</span>
          </span>
          <span className="points" title="Story points">
            {card.storyPoints ?? "–"}
            <span className="sr-only"> points</span>
          </span>
          {due ? (
            <span className="due-badge" data-due={due} title={`Due ${formatDay(card.dueOn!)}`}>
              <Icon name="calendar" size={12} />
              {due === "overdue" ? "Overdue" : formatDay(card.dueOn!)}
            </span>
          ) : null}
          <Avatar name={card.assigneeName} size={24} label={card.assigneeName ? `Assigned to ${card.assigneeName}` : undefined} />
          {canSave ? (
            <>
              <Select
                className="move"
                label={`Move ${card.key} to another status`}
                value={card.statusId}
                align="end"
                onChange={(statusId) => commit(card.id, statusId, null, originOf(card.id))}
                trigger={<Icon name="more" size={16} />}
                options={statuses.map((status) => ({
                  value: status.id,
                  label: status.name,
                  icon: <span className="dot" data-status={status.key} />,
                }))}
              />
              <button
                type="button"
                className="card-move-touch"
                aria-label={`Move ${card.key} to another status`}
                onClick={(event) => {
                  event.stopPropagation();
                  setMoveSheetCard(card);
                }}
              >
                Move to…
              </button>
            </>
          ) : null}
        </footer>
      </article>
    );
  }

  function renderColumn(status: Status, lane: string, showHead: boolean) {
    const all = ordered(status.id).filter((card) => inLane(card, lane));
    const list = all.filter(visible);
    const total = ordered(status.id).length;
    const over = status.wipLimit ? total > status.wipLimit : false;
    const isCollapsed = collapsed.has(status.id);
    return (
      <section
        key={`${lane}-${status.id}`}
        className="column"
        data-status={status.key}
        data-collapsed={isCollapsed ? "true" : undefined}
        data-over={drop?.statusId === status.id && draggingId ? "true" : "false"}
        data-wip-over={over ? "true" : undefined}
        aria-label={`${status.name}${lane !== "all" ? `, ${lanes.find((item) => item.id === lane)?.label}` : ""}`}
        onDragOver={(event) => {
          if (!draggingId) return;
          event.preventDefault();
          const beforeId = dropBeforeFromEvent(event, status.id);
          if (drop?.statusId !== status.id || drop.beforeId !== beforeId) setDrop({ statusId: status.id, beforeId });
        }}
        onDragLeave={(event) => {
          if (!(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node)) {
            setDrop((value) => (value?.statusId === status.id ? null : value));
          }
        }}
        onDrop={(event) => {
          event.preventDefault();
          const id = event.dataTransfer.getData("text/plain");
          const target = drop;
          setDrop(null);
          setDraggingId(null);
          if (!id || !target) return;
          const origin = originOf(id);
          if (origin.statusId === target.statusId && origin.beforeId === target.beforeId) return;
          if (target.beforeId === id) return;
          // Dragging one of several selected cards takes the others along.
          if (selected.has(id) && selected.size > 1) {
            const others = [...selected].filter((other) => other !== id);
            commit(id, target.statusId, target.beforeId, origin, true);
            const name = statuses.find((status) => status.id === target.statusId)?.name ?? "another column";
            void bulkSet("statusId", target.statusId, `${selected.size} issues moved to ${name}.`, others);
            return;
          }
          commit(id, target.statusId, target.beforeId, origin);
        }}
      >
        {showHead ? (
          <header className="column-head">
            <button
              type="button"
              className="column-toggle"
              aria-expanded={!isCollapsed}
              title={isCollapsed ? `Expand ${status.name}` : `Collapse ${status.name}`}
              onClick={() => toggleCollapsed(status.id)}
            >
              <span className="dot" data-status={status.key} aria-hidden="true" />
              <h2>{status.name}</h2>
            </button>
            <span className="column-meta">
              {editingWip === status.id ? (
                <input
                  className="wip-input"
                  type="number"
                  min={0}
                  max={99}
                  autoFocus
                  aria-label={`Work in progress limit for ${status.name}`}
                  defaultValue={status.wipLimit ?? ""}
                  onBlur={(event) => saveWip(status.id, event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") (event.target as HTMLInputElement).blur();
                    if (event.key === "Escape") setEditingWip(null);
                  }}
                />
              ) : (
                <button
                  type="button"
                  className="count"
                  data-wip={over ? "over" : undefined}
                  disabled={!canManage}
                  title={canManage ? "Set a work-in-progress limit" : undefined}
                  onClick={() => setEditingWip(status.id)}
                >
                  {total}
                  {status.wipLimit ? <span className="wip-max">/{status.wipLimit}</span> : null}
                  <span className="sr-only">
                    {" "}
                    issues{status.wipLimit ? `, limit ${status.wipLimit}${over ? ", over the limit" : ""}` : ""}
                  </span>
                </button>
              )}
            </span>
          </header>
        ) : null}
        {isCollapsed ? null : (
          <>
            {list.length === 0 ? (
              <p className="empty">
                <Icon name="layers" size={18} />
                <span className="empty-idle">{filtering && all.length > 0 ? "Hidden by filters" : "Nothing here"}</span>
                <span className="empty-drop">Drop to move here</span>
              </p>
            ) : null}
            {list.map((card, index) => renderCard(card, index))}
            {drop?.statusId === status.id && drop.beforeId === null && draggingId && list.length > 0 ? <div className="drop-line" aria-hidden="true" /> : null}
            {canSave && lane === lanes[lanes.length - 1]?.id ? (
              adding === status.id ? (
                <form
                  className="quick-add"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void addCard(status.id);
                  }}
                >
                  <textarea
                    autoFocus
                    value={draft}
                    rows={2}
                    maxLength={255}
                    placeholder="What needs doing? e.g. Fix login tomorrow p1 @sam #web"
                    aria-label={`New issue in ${status.name}`}
                    onChange={(event) => setDraft(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" && !event.shiftKey) {
                        event.preventDefault();
                        void addCard(status.id);
                      } else if (event.key === "Escape") {
                        setAdding(null);
                        setDraft("");
                      }
                    }}
                  />
                  <div className="quick-add-actions">
                    <button type="submit" className="button button-sm">Add</button>
                    <button type="button" className="button button-sm button-ghost" onClick={() => setAdding(null)}>
                      Cancel
                    </button>
                  </div>
                </form>
              ) : (
                <button type="button" className="add-card" onClick={() => setAdding(status.id)}>
                  <Icon name="plus" size={14} strokeWidth={2.2} />
                  Add issue
                </button>
              )
            ) : null}
          </>
        )}
      </section>
    );
  }

  const columnTemplate = statuses.map((status) => (collapsed.has(status.id) ? "52px" : "minmax(208px, 1fr)")).join(" ");

  return (
    <div className="board-wrap">
      <div className="board-toolbar" role="toolbar" aria-label="Board filters">
        <label className="board-search">
          <Icon name="search" size={14} />
          <input
            type="search"
            value={query}
            placeholder="Search this board"
            aria-label="Search this board"
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <ul className="avatar-filter" aria-label="Filter by assignee">
          {users.map((user) => (
            <li key={user.id}>
              <button
                type="button"
                aria-pressed={people.has(user.id)}
                title={user.name}
                onClick={() => toggle(people, user.id, setPeople)}
              >
                <Avatar name={user.name} size={28} label={`Only ${user.name}`} />
              </button>
            </li>
          ))}
        </ul>
        <button type="button" className="chip" aria-pressed={onlyMine} onClick={() => setOnlyMine((value) => !value)}>
          Only my issues
        </button>
        <Select
          label="Filter by type"
          value={types.size === 1 ? [...types][0]! : "all"}
          onChange={(value) => setTypes(value === "all" ? new Set() : new Set([value as IssueType]))}
          options={[
            { value: "all", label: "All types", icon: <Icon name="layers" /> },
            ...typeOrder.map((type) => ({ value: type, label: typeLabel[type], icon: <TypeIcon type={type} /> })),
          ]}
          className="toolbar-select"
        />
        {allLabels.length > 0 ? (
          <Select
            label="Filter by label"
            value={labelFilter.size === 1 ? [...labelFilter][0]! : "all"}
            onChange={(value) => setLabelFilter(value === "all" ? new Set() : new Set([value]))}
            options={[
              { value: "all", label: "All labels", icon: <Icon name="hash" /> },
              ...allLabels.map((label) => ({ value: label, label, icon: <Icon name="hash" /> })),
            ]}
            className="toolbar-select"
          />
        ) : null}
        {filtering ? (
          <button
            type="button"
            className="chip"
            onClick={() => {
              setPeople(new Set());
              setTypes(new Set());
              setLabelFilter(new Set());
              setOnlyMine(false);
            }}
          >
            Clear filters
          </button>
        ) : null}
        {views.map((view) => (
          <span key={view.id} className="view-chip">
            <button type="button" className="chip" aria-pressed={currentView === view.query} onClick={() => applyView(view.query)}>
              <Icon name="flag" size={12} /> {view.name}
            </button>
            {canSave ? (
              <button type="button" className="view-remove" aria-label={`Delete view ${view.name}`} onClick={() => void deleteView(workspaceSlug, view.id).then(() => router.refresh())}>
                <Icon name="plus" size={12} style={{ transform: "rotate(45deg)" }} />
              </button>
            ) : null}
          </span>
        ))}
        {canSave && filtering && !views.some((view) => view.query === currentView) ? (
          naming ? (
            <form
              className="view-form"
              onSubmit={(event) => {
                event.preventDefault();
                if (!viewName.trim()) return;
                void saveView(workspaceSlug, viewName, currentView, "board").then((result) => {
                  if (!result.ok) return toast({ message: result.error, tone: "error" });
                  setNaming(false);
                  setViewName("");
                  router.refresh();
                });
              }}
            >
              <input autoFocus value={viewName} onChange={(event) => setViewName(event.target.value)} placeholder="Name this view" aria-label="View name" />
              <button type="submit" className="button button-sm">Save</button>
            </form>
          ) : (
            <button type="button" className="chip" onClick={() => setNaming(true)}>
              <Icon name="plus" size={12} /> Save view
            </button>
          )
        ) : null}
        <span className="toolbar-spacer" />
        <Select
          label="Group by"
          value={groupBy}
          onChange={(value) => {
            setGroupBy(value as GroupBy);
            try {
              localStorage.setItem("hermione-board-group", value);
            } catch {}
          }}
          options={[
            { value: "none", label: "No swimlanes", icon: <Icon name="board" /> },
            { value: "assignee", label: "Group by assignee", icon: <Icon name="users" /> },
            { value: "epic", label: "Group by epic", icon: <Icon name="zap" /> },
          ]}
          align="end"
          className="toolbar-select"
        />
      </div>
      <p className="sr-only" role="status">
        {announcement}
      </p>
      <p className="sr-only" id="board-keyboard-help">
        Press Space to pick up the card, arrow keys to move it, Space to drop. Enter opens it. X selects it for moving with others.
      </p>
      {canSave && selected.size > 0 ? (
        <div className="bulk-bar board-bulk" role="toolbar" aria-label={`${selected.size} selected`}>
          <strong>{selected.size} selected</strong>
          <Select
            label="Move selected to"
            value=""
            onChange={(value) => value && void bulkSet("statusId", value, `${selected.size} issues moved to ${statuses.find((status) => status.id === value)?.name}.`)}
            options={[{ value: "", label: "Move to…" }, ...statuses.map((status) => ({ value: status.id, label: status.name, icon: <span className="dot" data-status={status.key} /> }))]}
          />
          <Select
            label="Assign selected"
            value="_"
            onChange={(value) => value !== "_" && void bulkSet("assigneeId", value, `Assignee set on ${selected.size}.`)}
            options={[{ value: "_", label: "Assignee…" }, { value: "", label: "Unassigned" }, ...users.map((user) => ({ value: user.id, label: user.name, icon: <Avatar name={user.name} size={20} label="" /> }))]}
          />
          <Select
            label="Set priority on selected"
            value=""
            onChange={(value) => value && void bulkSet("priority", value, `Priority set on ${selected.size}.`)}
            options={[{ value: "", label: "Priority…" }, ...(["highest", "high", "medium", "low", "lowest"] as Priority[]).map((priority) => ({ value: priority, label: priorityLabel[priority], icon: <PriorityIcon priority={priority} /> }))]}
          />
          <button type="button" className="button button-sm button-ghost danger-text" onClick={() => void bulkTrash()}>
            Move to Trash
          </button>
          <button type="button" className="text-button" onClick={() => setSelected(new Set())}>
            Clear selection
          </button>
        </div>
      ) : null}
      {error ? (
        <p className="board-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="board-scroll">
        {groupBy === "none" ? (
          <div className="board" style={{ gridTemplateColumns: columnTemplate, "--columns": statuses.length } as React.CSSProperties} data-dragging={draggingId ? "true" : "false"}>
            {statuses.map((status) => renderColumn(status, "all", true))}
          </div>
        ) : (
          <div className="lanes" data-dragging={draggingId ? "true" : "false"}>
            <div className="board board-heads" style={{ gridTemplateColumns: columnTemplate, "--columns": statuses.length } as React.CSSProperties}>
              {statuses.map((status) => (
                <div key={status.id} className="lane-head" data-status={status.key}>
                  <span className="dot" data-status={status.key} aria-hidden="true" />
                  {status.name}
                  <span className="count">{ordered(status.id).length}</span>
                </div>
              ))}
            </div>
            {lanes.map((lane) => (
              <details key={lane.id} className="lane" open>
                <summary>
                  {groupBy === "assignee" ? <Avatar name={lane.avatar ?? null} size={22} label="" /> : <TypeIcon type="epic" size={16} />}
                  <span>{lane.label}</span>
                  <span className="count">{cards.filter((card) => inLane(card, lane.id)).length}</span>
                </summary>
                <div className="board" style={{ gridTemplateColumns: columnTemplate, "--columns": statuses.length } as React.CSSProperties}>
                  {statuses.map((status) => renderColumn(status, lane.id, false))}
                </div>
              </details>
            ))}
          </div>
        )}
      </div>
      {moveSheetCard ? (
        <div
          className="move-sheet-backdrop"
          role="presentation"
          onClick={() => setMoveSheetCard(null)}
        >
          <div
            className="move-sheet"
            role="dialog"
            aria-modal="true"
            aria-label={`Move ${moveSheetCard.key}`}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="move-sheet-handle" aria-hidden="true" />
            <header className="move-sheet-head">
              <div>
                <span className="mono">{moveSheetCard.key}</span>
                <h3>{moveSheetCard.summary}</h3>
              </div>
              <button type="button" className="text-button" onClick={() => setMoveSheetCard(null)}>
                Cancel
              </button>
            </header>
            <ul className="move-sheet-list">
              {statuses.map((status) => {
                const current = status.id === moveSheetCard.statusId;
                return (
                  <li key={status.id}>
                    <button
                      type="button"
                      className="move-sheet-option"
                      data-current={current ? "true" : undefined}
                      onClick={() => {
                        const target = moveSheetCard;
                        setMoveSheetCard(null);
                        if (!current) commit(target.id, status.id, null, originOf(target.id));
                      }}
                    >
                      <span className="dot" data-status={status.key} aria-hidden="true" />
                      <span>{status.name}</span>
                      {current ? <Icon name="check" size={16} /> : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      ) : null}
    </div>
  );
}

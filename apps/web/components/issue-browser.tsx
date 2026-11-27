"use client";

import { ExampleButton } from "./example-button";
import { EmptyArt } from "./illustrations";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Fragment, useEffect, useMemo, useRef, useState, ViewTransition } from "react";
import { compareRank, type IssueType, type Priority } from "@hermione/domain";
import { matchesFilter, parseFilter, type FilterContext } from "@hermione/core";
import { bulkUpdate, deleteIssues, deleteView, rankIssue, saveView, setArchived, type EditableField } from "@/app/w/[workspace]/issues/work-actions";
import { formatDay, priorityLabel, typeLabel } from "@/lib/format";
import { Avatar } from "./avatar";
import { Icon, PriorityIcon, TypeIcon } from "./icons";
import { Select } from "./select";
import { useAction } from "./use-action";

export interface IssueRow {
  id: string;
  key: string;
  number: number;
  summary: string;
  type: IssueType;
  statusId: string;
  statusKey: string;
  statusName: string;
  statusPosition: number;
  priority: Priority;
  assigneeId: string | null;
  assigneeName: string | null;
  parentKey: string | null;
  points: number | null;
  labels: string[];
  dueOn: string | null;
  done: boolean;
  archived: boolean;
  rank: string;
  sprintName: string | null;
  updatedAt: string;
}

const pageSize = 200;

type Option = { id: string; label: string; key?: string };

const priorityOrder: Priority[] = ["highest", "high", "medium", "low", "lowest"];
const types: IssueType[] = ["epic", "story", "task", "bug", "subtask"];
const sorts = ["rank", "key", "summary", "status", "priority", "assignee", "points", "due", "updated"] as const;
type Sort = (typeof sorts)[number];

function compare(a: IssueRow, b: IssueRow, sort: Sort): number {
  switch (sort) {
    case "key":
      return a.number - b.number;
    case "summary":
      return a.summary.localeCompare(b.summary);
    case "status":
      return a.statusPosition - b.statusPosition;
    case "priority":
      return priorityOrder.indexOf(a.priority) - priorityOrder.indexOf(b.priority);
    case "assignee":
      return (a.assigneeName ?? "~").localeCompare(b.assigneeName ?? "~");
    case "points":
      return (a.points ?? -1) - (b.points ?? -1);
    case "due":
      return (a.dueOn ?? "9999").localeCompare(b.dueOn ?? "9999");
    case "updated":
      return b.updatedAt.localeCompare(a.updatedAt);
    default:
      return compareRank(a.rank, b.rank);
  }
}

export function IssueBrowser({
  slug,
  rows,
  statuses,
  users,
  sprints,
  views,
  label,
  defaultSort,
  rankable = false,
  editable,
  labelColors = {},
  filterContext,
  viewPage = "issues",
}: {
  slug: string;
  rows: IssueRow[];
  statuses: Option[];
  users: Option[];
  sprints: Option[];
  views: { id: string; name: string; query: string }[];
  label: string;
  defaultSort: Sort;
  rankable?: boolean;
  editable: boolean;
  labelColors?: Record<string, string>;
  /** Who "me" is, today, and the running sprint, for the filter language (C8). */
  filterContext?: FilterContext;
  /** Which page saved views belong to (C9). */
  viewPage?: "issues" | "backlog";
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const { run } = useAction();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [naming, setNaming] = useState(false);
  const [viewName, setViewName] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  // Long lists render in pages as you scroll, so 5,000 issues open as fast as 50.
  const [limit, setLimit] = useState(pageSize);
  const more = useRef<HTMLDivElement>(null);

  const get = (name: string) => params.get(name) ?? "";
  const sort = (sorts.includes(get("sort") as Sort) ? get("sort") : defaultSort) as Sort;
  const dir = get("dir") === "desc" ? -1 : 1;
  const filters = { q: get("q"), type: get("type"), status: get("status"), priority: get("priority"), assignee: get("assignee"), label: get("label"), archived: get("archived") };
  const query = useMemo(() => parseFilter(filters.q), [filters.q]);
  const context: FilterContext = filterContext ?? { meId: null, today: new Date().toISOString().slice(0, 10), currentSprint: null };
  const [typed, setTyped] = useState(filters.q);
  const [helping, setHelping] = useState(false);
  const filtered = Object.entries(filters).some(([name, value]) => value && name !== "archived");
  const allLabels = useMemo(() => [...new Set(rows.flatMap((row) => row.labels))].sort((a, b) => a.localeCompare(b)), [rows]);

  function set(next: Record<string, string>) {
    const query = new URLSearchParams(params.toString());
    for (const [name, value] of Object.entries(next)) {
      if (value) query.set(name, value);
      else query.delete(name);
    }
    const text = query.toString();
    router.replace(text ? `${pathname}?${text}` : pathname, { scroll: false });
  }

  const visible = rows
    .filter((row) => (filters.archived === "1" ? row.archived : !row.archived))
    .filter((row) => !filters.type || row.type === filters.type)
    .filter((row) => !filters.status || row.statusId === filters.status)
    .filter((row) => !filters.priority || row.priority === filters.priority)
    .filter((row) => !filters.assignee || (row.assigneeId ?? "none") === filters.assignee)
    .filter((row) => !filters.label || row.labels.includes(filters.label))
    .filter((row) => !query.terms.length && !query.text.length ? true : matchesFilter(row, query, context))
    .sort((a, b) => compare(a, b, sort) * dir);

  // Group by (C10): rows keep their sort inside each group.
  const groupBy = (["status", "assignee", "priority", "label", "parent", "sprint"] as const).find((name) => name === get("group")) ?? null;
  const groupOf = (row: IssueRow): { id: string; name: string; order: number | string } => {
    switch (groupBy) {
      case "status":
        return { id: row.statusId, name: row.statusName, order: row.statusPosition };
      case "assignee":
        return { id: row.assigneeId ?? "", name: row.assigneeName ?? "Unassigned", order: row.assigneeName ? `a${row.assigneeName}` : "z" };
      case "priority":
        return { id: row.priority, name: priorityLabel[row.priority], order: priorityOrder.indexOf(row.priority) };
      case "label":
        return { id: row.labels[0] ?? "", name: row.labels[0] ?? "No label", order: row.labels[0] ? `a${row.labels[0].toLowerCase()}` : "z" };
      case "parent":
        return { id: row.parentKey ?? "", name: row.parentKey ?? "No parent", order: row.parentKey ? `a${String(row.parentKey).padStart(12, "0")}` : "z" };
      case "sprint":
        return { id: row.sprintName ?? "", name: row.sprintName ?? "Backlog", order: row.sprintName ? `a${row.sprintName}` : "z" };
      default:
        return { id: "", name: "", order: 0 };
    }
  };
  if (groupBy) {
    const order = (row: IssueRow) => groupOf(row).order;
    visible.sort((a, b) => {
      const x = order(a);
      const y = order(b);
      return x === y ? 0 : x < y ? -1 : 1;
    });
  }
  const groupCounts = new Map<string, number>();
  if (groupBy) for (const row of visible) groupCounts.set(groupOf(row).id, (groupCounts.get(groupOf(row).id) ?? 0) + 1);

  const canRank = rankable && editable && sort === "rank" && dir === 1 && !filtered && !groupBy;
  const allSelected = visible.length > 0 && visible.every((row) => selected.has(row.id));
  const visibleIds = new Set(visible.map((row) => row.id));
  const ids = [...selected].filter((id) => visibleIds.has(id));
  const shown = visible.length > limit ? visible.slice(0, limit) : visible;
  const listKey = `${params.toString()}|${sort}|${dir}`;
  useEffect(() => setLimit(pageSize), [listKey]);
  useEffect(() => {
    const node = more.current;
    if (!node) return;
    const observer = new IntersectionObserver((entries) => entries.some((entry) => entry.isIntersecting) && setLimit((value) => value + pageSize), { rootMargin: "600px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, [shown.length, visible.length]);
  const today = new Date().toISOString().slice(0, 10);

  function header(name: Sort, text: string) {
    const active = sort === name;
    return (
      <th scope="col" aria-sort={active ? (dir === 1 ? "ascending" : "descending") : "none"}>
        <button type="button" className="sort-button" onClick={() => set({ sort: name === defaultSort && active && dir === -1 ? "" : name, dir: active && dir === 1 ? "desc" : "" })}>
          {text}
          <Icon name="chevron-down" size={12} className="sort-caret" data-active={active} data-dir={dir === 1 ? "asc" : "desc"} />
        </button>
      </th>
    );
  }

  async function bulk(field: EditableField, value: string, message: string) {
    const ok = await run(() => bulkUpdate(slug, ids, field, value), message);
    if (ok) setSelected(new Set());
  }

  return (
    <div className="browser">
      {views.length > 0 || editable ? (
        <div className="views" role="group" aria-label="Saved views">
          <Link href={pathname} className="chip" aria-current={params.toString() === "" ? "page" : undefined}>
            All
          </Link>
          {views.map((view) => (
            <span key={view.id} className="view-chip">
              <Link href={`${pathname}?${view.query}`} className="chip" aria-current={params.toString() === view.query ? "page" : undefined}>
                <Icon name="flag" size={12} />
                {view.name}
              </Link>
              {editable ? (
                <button type="button" className="view-remove" aria-label={`Delete view ${view.name}`} onClick={() => run(() => deleteView(slug, view.id), "View deleted.")}>
                  <Icon name="plus" size={12} style={{ transform: "rotate(45deg)" }} />
                </button>
              ) : null}
            </span>
          ))}
          {editable && params.toString() && !views.some((view) => view.query === params.toString()) ? (
            naming ? (
              <form
                className="view-form"
                onSubmit={async (event) => {
                  event.preventDefault();
                  const ok = await run(() => saveView(slug, viewName, params.toString(), viewPage), "View saved.");
                  if (ok) {
                    setNaming(false);
                    setViewName("");
                  }
                }}
              >
                <input autoFocus value={viewName} onChange={(event) => setViewName(event.target.value)} placeholder="Name this view" aria-label="View name" />
                <button type="submit" className="button button-sm">Save</button>
              </form>
            ) : (
              <button type="button" className="chip chip-add" onClick={() => setNaming(true)}>
                <Icon name="plus" size={12} /> Save this view
              </button>
            )
          ) : null}
        </div>
      ) : null}

      <div className="filter-bar" role="search">
        <label className="board-search">
          <Icon name="search" size={14} />
          <input
            type="search"
            value={typed}
            placeholder="Filter: text, or status:open assignee:me due<7d #web"
            aria-label="Filter by text or key"
            onFocus={() => setHelping(true)}
            onBlur={() => window.setTimeout(() => setHelping(false), 200)}
            onChange={(event) => {
              setTyped(event.target.value);
              set({ q: event.target.value });
            }}
          />
        </label>
        <Select
          className="toolbar-select"
          label="Group by"
          value={groupBy ?? ""}
          onChange={(value) => set({ group: value })}
          options={[
            { value: "", label: "No grouping", icon: <Icon name="layers" /> },
            { value: "status", label: "Group by status" },
            { value: "assignee", label: "Group by assignee" },
            { value: "priority", label: "Group by priority" },
            { value: "parent", label: "Group by epic / parent" },
            { value: "label", label: "Group by label" },
            { value: "sprint", label: "Group by sprint" },
          ]}
        />
        <Select
          className="toolbar-select"
          label="Type"
          value={filters.type || "all"}
          onChange={(value) => set({ type: value === "all" ? "" : value })}
          options={[{ value: "all", label: "Any type", icon: <Icon name="layers" /> }, ...types.map((type) => ({ value: type, label: typeLabel[type], icon: <TypeIcon type={type} /> }))]}
        />
        <Select
          className="toolbar-select"
          label="Status"
          value={filters.status || "all"}
          onChange={(value) => set({ status: value === "all" ? "" : value })}
          options={[{ value: "all", label: "Any status", icon: <span className="dot" /> }, ...statuses.map((status) => ({ value: status.id, label: status.label, icon: <span className="dot" data-status={status.key} /> }))]}
        />
        <Select
          className="toolbar-select"
          label="Priority"
          value={filters.priority || "all"}
          onChange={(value) => set({ priority: value === "all" ? "" : value })}
          options={[{ value: "all", label: "Any priority", icon: <Icon name="flag" /> }, ...priorityOrder.map((priority) => ({ value: priority, label: priorityLabel[priority], icon: <PriorityIcon priority={priority} /> }))]}
        />
        <Select
          className="toolbar-select"
          label="Assignee"
          value={filters.assignee || "all"}
          onChange={(value) => set({ assignee: value === "all" ? "" : value })}
          options={[
            { value: "all", label: "Anyone", icon: <Icon name="users" /> },
            { value: "none", label: "Unassigned", icon: <Avatar name={null} size={20} /> },
            ...users.map((user) => ({ value: user.id, label: user.label, icon: <Avatar name={user.label} size={20} label="" /> })),
          ]}
        />
        {allLabels.length ? (
          <Select
            className="toolbar-select"
            label="Label"
            value={filters.label || "all"}
            onChange={(value) => set({ label: value === "all" ? "" : value })}
            options={[{ value: "all", label: "Any label", icon: <Icon name="hash" /> }, ...allLabels.map((item) => ({ value: item, label: item, icon: <Icon name="hash" /> }))]}
          />
        ) : null}
        <button type="button" className="chip" aria-pressed={filters.archived === "1"} onClick={() => set({ archived: filters.archived === "1" ? "" : "1" })}>
          <Icon name="folder" size={13} /> Archived
        </button>
        {filtered ? (
          <button type="button" className="chip" onClick={() => set({ q: "", type: "", status: "", priority: "", assignee: "", label: "" })}>
            Clear filters
          </button>
        ) : null}
        <span className="toolbar-spacer" />
        <span className="muted result-count">
          {visible.length} {visible.length === 1 ? "issue" : "issues"}
        </span>
      </div>
      {helping || query.problems.length ? (
        <div className="filter-builder" aria-label="Filter building blocks">
          {query.problems.map((problem) => (
            <p key={problem} className="filter-problem" role="status">
              {problem}
            </p>
          ))}
          <div className="filter-chips">
            {["is:open", "assignee:me", "is:late", "due<7d", "is:unassigned", "sprint:current", "type:bug", "p1", "updated<7d", ...allLabels.slice(0, 4).map((label) => `#${label}`)].map((chip) => (
              <button
                key={chip}
                type="button"
                className="chip-button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  const next = `${typed.trim()} ${chip}`.trim() + " ";
                  setTyped(next);
                  set({ q: next.trim() });
                }}
              >
                {chip}
              </button>
            ))}
            <span className="muted filter-hint">Put - in front to leave out, e.g. -type:epic</span>
          </div>
        </div>
      ) : null}

      {editable && ids.length > 0 ? (
        <div className="bulk-bar" role="toolbar" aria-label={`${ids.length} selected`}>
          <strong>{ids.length} selected</strong>
          <Select label="Set status" value="" onChange={(value) => value && bulk("statusId", value, `Status set on ${ids.length}.`)} options={[{ value: "", label: "Status…" }, ...statuses.map((status) => ({ value: status.id, label: status.label, icon: <span className="dot" data-status={status.key} /> }))]} />
          <Select label="Set assignee" value="_" onChange={(value) => value !== "_" && bulk("assigneeId", value, `Assignee set on ${ids.length}.`)} options={[{ value: "_", label: "Assignee…" }, { value: "", label: "Unassigned" }, ...users.map((user) => ({ value: user.id, label: user.label, icon: <Avatar name={user.label} size={20} label="" /> }))]} />
          <Select label="Set priority" value="" onChange={(value) => value && bulk("priority", value, `Priority set on ${ids.length}.`)} options={[{ value: "", label: "Priority…" }, ...priorityOrder.map((priority) => ({ value: priority, label: priorityLabel[priority], icon: <PriorityIcon priority={priority} /> }))]} />
          <Select label="Move to sprint" value="_" onChange={(value) => value !== "_" && bulk("sprintId", value, `Moved ${ids.length}.`)} options={[{ value: "_", label: "Sprint…" }, { value: "", label: "Backlog" }, ...sprints.map((sprint) => ({ value: sprint.id, label: sprint.label, icon: <Icon name="target" /> }))]} />
          <button type="button" className="button button-sm button-ghost" onClick={async () => { const ok = await run(() => setArchived(slug, ids, filters.archived !== "1"), filters.archived === "1" ? "Restored." : "Archived."); if (ok) setSelected(new Set()); }}>
            {filters.archived === "1" ? "Restore" : "Archive"}
          </button>
          {confirmDelete ? (
            <span className="confirm">
              Move {ids.length} to the Trash for 30 days?
              <button type="button" className="button button-sm button-danger" onClick={async () => { const ok = await run(() => deleteIssues(slug, ids), `Moved ${ids.length} to the Trash.`); if (ok) { setSelected(new Set()); setConfirmDelete(false); } }}>
                Delete
              </button>
              <button type="button" className="button button-sm button-ghost" onClick={() => setConfirmDelete(false)}>Keep</button>
            </span>
          ) : (
            <button type="button" className="button button-sm button-ghost danger-text" onClick={() => setConfirmDelete(true)}>Delete</button>
          )}
          <button type="button" className="text-button" onClick={() => setSelected(new Set())}>Clear selection</button>
        </div>
      ) : null}

      {visible.length === 0 ? (
        <div className="empty-state">
          <EmptyArt kind="search" />
          <strong>{rows.length === 0 ? "Nothing here yet." : "No issues match."}</strong>
          <p>{rows.length === 0 ? "Issues you create will show up in this list." : "Try another filter, or clear them."}</p>
          {rows.length === 0 && editable ? (
            <div className="empty-actions">
              <ExampleButton slug={slug} kind="issues" />
            </div>
          ) : null}
        </div>
      ) : (
        <div className="table-scroll">
          <table className="grid-table" data-rankable={canRank}>
            <caption className="sr-only">
              {label}, {visible.length} rows{canRank ? ". Drag rows by the handle to rank them." : ""}
            </caption>
            <thead>
              <tr>
                {editable ? (
                  <th scope="col" className="check-cell">
                    <input type="checkbox" aria-label="Select all" checked={allSelected} onChange={() => setSelected(allSelected ? new Set() : new Set(visible.map((row) => row.id)))} />
                  </th>
                ) : null}
                {canRank ? <th scope="col" className="sr-only">Rank</th> : null}
                {header("key", "Key")}
                {header("summary", "Summary")}
                {header("status", "Status")}
                {header("priority", "Priority")}
                {header("assignee", "Assignee")}
                {header("points", "Points")}
                {header("due", "Due")}
              </tr>
            </thead>
            <tbody>
              {shown.map((row, index) => (
                <Fragment key={row.id}>
                {groupBy && (index === 0 || groupOf(shown[index - 1]!).id !== groupOf(row).id) ? (
                  <tr className="group-row">
                    <th scope="rowgroup" colSpan={7 + (editable ? 1 : 0)}>
                      {groupOf(row).name} <span className="count">{groupCounts.get(groupOf(row).id) ?? 0}</span>
                    </th>
                  </tr>
                ) : null}
                <tr
                  key={row.id}
                  data-menu="issue"
                  data-menu-id={row.id}
                  data-menu-key={row.key}
                  data-menu-archived={row.archived}
                  style={{ "--i": Math.min(index, 14) } as React.CSSProperties}
                  data-selected={selected.has(row.id)}
                  data-drop-before={overId === row.id && dragId !== row.id ? "true" : undefined}
                  draggable={canRank}
                  onDragStart={(event) => {
                    setDragId(row.id);
                    event.dataTransfer.effectAllowed = "move";
                    event.dataTransfer.setData("text/plain", row.id);
                  }}
                  onDragOver={(event) => {
                    if (!dragId) return;
                    event.preventDefault();
                    setOverId(row.id);
                  }}
                  onDragEnd={() => {
                    setDragId(null);
                    setOverId(null);
                  }}
                  onDrop={(event) => {
                    event.preventDefault();
                    const moved = dragId;
                    setDragId(null);
                    setOverId(null);
                    if (!moved || moved === row.id) return;
                    void run(() => rankIssue(slug, moved, row.id, visible.map((item) => item.id)), "Backlog re-ranked.");
                  }}
                >
                  {editable ? (
                    <td className="check-cell">
                      <input
                        type="checkbox"
                        aria-label={`Select ${row.key}`}
                        checked={selected.has(row.id)}
                        onChange={() =>
                          setSelected((current) => {
                            const next = new Set(current);
                            if (next.has(row.id)) next.delete(row.id);
                            else next.add(row.id);
                            return next;
                          })
                        }
                      />
                    </td>
                  ) : null}
                  {canRank ? (
                    <td className="rank-cell">
                      <span className="drag-handle" aria-hidden="true" />
                      <span className="sr-only">{index + 1}</span>
                    </td>
                  ) : null}
                  <td className="mono">
                    <span className="key-cell">
                      <TypeIcon type={row.type} size={14} />
                      {row.key}
                    </span>
                  </td>
                  <td>
                    <Link className="summary-link" href={`/w/${slug}/issues/${row.key}`}>
                      <ViewTransition name={`issue-${row.key}`}>
                        <span>{row.summary}</span>
                      </ViewTransition>
                    </Link>
                    {row.labels.length ? (
                      <span className="row-labels">
                        {row.labels.map((item) => (
                          <span key={item} className="row-label" style={labelColors[item.toLowerCase()] ? ({ "--label": labelColors[item.toLowerCase()] } as React.CSSProperties) : undefined}>
                            {item}
                          </span>
                        ))}
                      </span>
                    ) : null}
                  </td>
                  <td>
                    <span className="status" data-status={row.statusKey}>
                      <span className="dot" data-status={row.statusKey} aria-hidden="true" />
                      {row.statusName}
                    </span>
                  </td>
                  <td>
                    <span className="priority priority-with-icon" data-priority={row.priority}>
                      <PriorityIcon priority={row.priority} />
                      {priorityLabel[row.priority]}
                    </span>
                  </td>
                  <td>
                    <span className="person">
                      <Avatar name={row.assigneeName} size={22} label="" />
                      {row.assigneeName ?? <span className="muted">Unassigned</span>}
                    </span>
                  </td>
                  <td>
                    <span className="points">{row.points ?? "–"}</span>
                  </td>
                  <td>
                    {row.dueOn ? (
                      <span className="due-badge" data-due={!row.done && row.dueOn < today ? "overdue" : !row.done && row.dueOn <= new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10) ? "soon" : undefined}>
                        {formatDay(row.dueOn)}
                      </span>
                    ) : (
                      <span className="muted">–</span>
                    )}
                  </td>
                </tr>
                </Fragment>
              ))}
            </tbody>
          </table>
          {visible.length > shown.length ? (
            <div ref={more} className="load-more">
              <button type="button" className="button button-sm button-ghost" onClick={() => setLimit((value) => value + pageSize)}>
                Show more ({visible.length - shown.length} left)
              </button>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}

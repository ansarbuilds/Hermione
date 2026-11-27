/**
 * The filter language (C8), typed in any issue list's filter box:
 *
 *   status:open assignee:me due<7d label:web "login page" -type:epic
 *
 * - `status:` a status name (or the start of one), or open / done
 * - `assignee:` me, none, or a name / @handle; `@me` and `@sam` work too
 * - `type:` `priority:` (or p1–p4) `label:` (or #web) `sprint:` current / none / a name
 * - `due<7d` `due>2d` `due:today` `due:none` `due<2026-12-01`; `points>3` `points:none`; `updated<7d`
 * - `is:open` `is:done` `is:late` `is:unassigned` `is:mine`
 * - `-` before any of them leaves those out; anything else is text to find,
 *   "quoted" to keep words together.
 *
 * Plain functions of a row, so lists, saved views, pages (C31) and the
 * assistant read the same filters.
 */
export type FilterRow = {
  key: string;
  summary: string;
  type: string;
  statusName: string;
  priority: string;
  assigneeId: string | null;
  assigneeName: string | null;
  labels: string[];
  dueOn: string | null;
  points: number | null;
  done: boolean;
  sprintName: string | null;
  updatedAt: string;
};

export type FilterContext = { meId: string | null; today: string; currentSprint: string | null; handles?: Record<string, string> };

type Term = { not: boolean; field: string; op: ":" | "<" | ">"; value: string };
export type Filter = { terms: Term[]; text: string[]; problems: string[] };

const fields = new Set(["status", "assignee", "type", "priority", "label", "sprint", "due", "points", "updated", "is"]);
const priorityCodes: Record<string, string> = { p0: "highest", p1: "highest", p2: "high", p3: "medium", p4: "low", p5: "lowest", urgent: "highest" };

export function parseFilter(input: string): Filter {
  const filter: Filter = { terms: [], text: [], problems: [] };
  for (const match of input.matchAll(/(-?)(?:([a-z]+)([:<>])("([^"]*)"|\S+)|"([^"]*)"|(\S+))/gi)) {
    const [, minus, field, op, rawValue, quoted, phrase, word] = match;
    const not = minus === "-";
    if (field && op && rawValue !== undefined) {
      const name = field.toLowerCase();
      if (fields.has(name)) {
        filter.terms.push({ not, field: name, op: op as Term["op"], value: (quoted ?? rawValue).toLowerCase() });
        continue;
      }
      filter.problems.push(`“${field}” isn't a filter; try status, assignee, label, due, type, priority, sprint or points.`);
      filter.text.push(`${field}${op}${quoted ?? rawValue}`.toLowerCase());
      continue;
    }
    const plain = (phrase ?? word ?? "").trim();
    if (!plain) continue;
    if (/^@\S+$/.test(plain)) filter.terms.push({ not, field: "assignee", op: ":", value: plain.slice(1).toLowerCase() });
    else if (/^#\S+$/.test(plain)) filter.terms.push({ not, field: "label", op: ":", value: plain.slice(1).toLowerCase() });
    else if (/^p[0-5]$/i.test(plain)) filter.terms.push({ not, field: "priority", op: ":", value: plain.toLowerCase() });
    else filter.text.push(`${not ? "-" : ""}${plain.toLowerCase()}`);
  }
  return filter;
}

const DAY = 86_400_000;
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);

/** "7d", "2w", "today", "tomorrow" or a date, as a day relative to today. */
function dayOf(value: string, today: string): string | null {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  if (value === "today") return today;
  if (value === "tomorrow") return addDays(today, 1);
  if (value === "yesterday") return addDays(today, -1);
  const span = /^(\d{1,3})([dw])$/.exec(value);
  return span ? addDays(today, Number(span[1]) * (span[2] === "w" ? 7 : 1)) : null;
}

function compare(value: number | string | null, op: Term["op"], target: number | string): boolean {
  if (value === null) return false;
  return op === "<" ? value < target : op === ">" ? value > target : value === target;
}

function test(row: FilterRow, term: Term, ctx: FilterContext): boolean {
  const v = term.value;
  switch (term.field) {
    case "is":
      if (v === "open") return !row.done;
      if (v === "done" || v === "closed") return row.done;
      if (v === "late" || v === "overdue") return !row.done && Boolean(row.dueOn && row.dueOn < ctx.today);
      if (v === "unassigned") return !row.assigneeId;
      if (v === "mine") return Boolean(ctx.meId) && row.assigneeId === ctx.meId;
      return false;
    case "status":
      if (v === "open") return !row.done;
      if (v === "done" || v === "closed") return row.done;
      {
        const status = row.statusName.toLowerCase();
        return status.startsWith(v) || status.split(/\s+/).some((word) => word.startsWith(v)) || status.replace(/\s+/g, "") === v.replace(/[\s_-]+/g, "");
      }
    case "assignee": {
      if (v === "me") return Boolean(ctx.meId) && row.assigneeId === ctx.meId;
      if (v === "none" || v === "nobody") return !row.assigneeId;
      if (!row.assigneeId) return false;
      const handle = ctx.handles?.[row.assigneeId]?.toLowerCase();
      const name = (row.assigneeName ?? "").toLowerCase();
      return handle === v || name.split(/\s+/)[0] === v || name.includes(v);
    }
    case "type":
      return row.type === (v === "feature" ? "story" : v.replace(/s$/, ""));
    case "priority":
      return row.priority === (priorityCodes[v] ?? v);
    case "label":
      return row.labels.some((label) => label.toLowerCase() === v);
    case "sprint":
      if (v === "none" || v === "backlog") return !row.sprintName;
      if (v === "current" || v === "active") return Boolean(ctx.currentSprint) && row.sprintName === ctx.currentSprint;
      return (row.sprintName ?? "").toLowerCase().startsWith(v);
    case "due": {
      if (v === "none") return !row.dueOn;
      if (v === "any") return Boolean(row.dueOn);
      const day = dayOf(v, ctx.today);
      if (!day) return false;
      // "due<7d" means due within the next week, late ones included, while still open.
      if (term.op === "<") return !row.done && compare(row.dueOn, "<", addDays(day, 1));
      return compare(row.dueOn, term.op, day);
    }
    case "updated": {
      const span = /^(\d{1,3})([dw])$/.exec(v);
      if (!span) {
        const day = dayOf(v, ctx.today);
        return day ? compare(row.updatedAt.slice(0, 10), term.op, day) : false;
      }
      const since = addDays(ctx.today, -Number(span[1]) * (span[2] === "w" ? 7 : 1));
      // "updated<7d": changed within the last week; "updated>7d": not touched for a week.
      return term.op === ">" ? row.updatedAt.slice(0, 10) < since : row.updatedAt.slice(0, 10) >= since;
    }
    case "points":
      if (v === "none") return row.points === null;
      return /^\d+$/.test(v) ? compare(row.points, term.op, Number(v)) : false;
  }
  return false;
}

export function matchesFilter(row: FilterRow, filter: Filter, ctx: FilterContext): boolean {
  for (const term of filter.terms) if (test(row, term, ctx) === term.not) return false;
  const haystack = `${row.key} ${row.summary} ${row.labels.join(" ")}`.toLowerCase();
  for (const word of filter.text) {
    const not = word.startsWith("-") && word.length > 1;
    if (haystack.includes(not ? word.slice(1) : word) === not) return false;
  }
  return true;
}

/** Whether the text uses any filter words (so the list shows the filter help). */
export const usesFilterWords = (input: string) => parseFilter(input).terms.length > 0;

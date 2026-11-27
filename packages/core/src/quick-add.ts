import type { IssueType, Priority, Workspace } from "@hermione/domain";
import { dateIn } from "./assistant/engine";
import type { IssueFields } from "./issues";

/**
 * Quick add (C2): "Fix login tomorrow p1 @sam #web 3pts" becomes an issue with
 * those fields, the words left over as its summary. Shared by the board, the
 * list and ⌘K, so they all read the same shorthand:
 *
 * - `p0`/`p1` highest, `p2` high, `p3` medium, `p4` low; or `!!!`, `!!`
 * - `@name` assignee (a handle, first name or `@me`)
 * - `#label`
 * - `3pts`, `3p`, `3 points`
 * - `today`, `tomorrow`, `friday`, `next week`, `in 3 days`, `dec 3`, optionally after `due`/`by`/`on`
 * - `bug:`, `task:`, `story:`, `epic:` at the start
 */
export type QuickAdd = Partial<Omit<IssueFields, "summary">> & { summary: string };

const priorityCodes: Record<string, Priority> = { p0: "highest", p1: "highest", p2: "high", p3: "medium", p4: "low", p5: "lowest" };
const typeWords: Record<string, IssueType> = { bug: "bug", task: "task", story: "story", feature: "story", epic: "epic", chore: "task" };
const DAY = "(?:mon|tues|wednes|thurs|fri|satur|sun)day";
const MONTH = "(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?\\s+\\d{1,2}";
const datePhrase = new RegExp(
  `(?:^|\\s)(?:(?:due|by|on|until)\\s+)?(today|tonight|tomorrow|eod|next week|end of (?:the )?week|in \\d{1,2} (?:days?|weeks?)|(?:next |this )?(?:${DAY})|${MONTH}|\\d{4}-\\d{2}-\\d{2})(?=\\s|$|[,.])`,
  "i",
);

export function parseQuickAdd(text: string, workspace: Pick<Workspace, "users">, meId: string | null, today = new Date()): QuickAdd {
  let rest = ` ${text.trim()} `;
  const out: QuickAdd = { summary: "" };
  const take = (pattern: RegExp, use: (match: RegExpExecArray) => boolean | void) => {
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(rest))) {
      if (use(match) === false) break;
      rest = rest.slice(0, match.index) + " " + rest.slice(match.index + match[0].length);
      if (!pattern.global) break;
      pattern.lastIndex = 0;
    }
  };

  const typed = /^\s*(bug|task|story|feature|epic|chore)\s*:\s*/i.exec(rest);
  if (typed) {
    out.type = typeWords[typed[1]!.toLowerCase()];
    rest = " " + rest.slice(typed[0].length);
  }
  take(/\s(p[0-5])(?=\s)/i, (match) => {
    out.priority = priorityCodes[match[1]!.toLowerCase()];
  });
  if (!out.priority) {
    take(/\s(!{1,3})(?=\s)/, (match) => {
      out.priority = match[1]!.length === 3 ? "highest" : match[1]!.length === 2 ? "high" : "medium";
    });
  }
  take(/\s@([\p{L}0-9_.-]{1,32})(?=\s)/u, (match) => {
    const name = match[1]!.toLowerCase();
    if (name === "me") {
      out.assigneeId = meId;
      return;
    }
    const user = workspace.users.find((item) => {
      const first = item.name.split(/\s+/)[0]!.toLowerCase();
      const handle = item.handle.toLowerCase();
      return handle === name || first === name || item.name.toLowerCase().replace(/\s+/g, "") === name;
    });
    if (!user) return false; // "@" in an email or a name we don't know stays in the summary.
    out.assigneeId = user.id;
  });
  const labels: string[] = [];
  take(/\s#([\p{L}0-9_-]{1,40})(?=\s)/gu, (match) => {
    labels.push(match[1]!);
  });
  if (labels.length) out.labels = labels;
  take(/\s(\d{1,3})\s?(?:pts?|points?|sp)(?=\s)/i, (match) => {
    out.storyPoints = Number(match[1]);
  });
  const date = datePhrase.exec(rest);
  if (date) {
    const due = dateIn(date[1]!, today);
    if (due) {
      out.dueOn = due;
      rest = rest.slice(0, date.index) + " " + rest.slice(date.index + date[0].length);
    }
  }
  out.summary = rest.replace(/\s+/g, " ").replace(/\s+([,.;:])/g, "$1").replace(/^[\s,;:–-]+|[\s,;:–-]+$/g, "").trim();
  if (out.summary) out.summary = out.summary[0]!.toUpperCase() + out.summary.slice(1);
  return out;
}

import type { ToolCall } from "./tools";

/**
 * The built-in command engine: turns plain sentences into tool calls with
 * patterns, no model needed. It answers the common requests instantly and
 * offline; anything it can't place goes to the local model when one is set up.
 *
 * Its rules are ordered so a request is read by the most specific rule first,
 * and with two guards everywhere: a question never changes anything, and
 * taking something off an issue ("remove the label", "remove me from") is
 * never read as deleting the issue. tests/assistant-corpus.test.ts pins
 * hundreds of real requests to what they must do.
 */

export type EngineContext = {
  /** The issue open on screen, for "this" and "it". */
  currentKey: string | null;
  statuses: string[];
  /** The title of the page open on screen, for "this page". */
  currentPage?: string | null;
  /** Issue keys the conversation was last about ("assign it to me" after "create a bug"). */
  lastKeys?: string[];
  /** What the previous answer did, for "same for HER-6" and "oops, I meant…". */
  previous?: ToolCall[];
};

/** Stands for the issue a request has just created, until the executor knows its key. */
export const NEW_ISSUE = "$new";

const KEY = /\b([A-Za-z][A-Za-z0-9]{1,9}-\d+)\b/g;

function explicitKeysIn(text: string): string[] {
  return [...new Set([...text.matchAll(KEY)].map((match) => match[1]!.toUpperCase()))];
}

// "this" and "it" mean the open issue, but not in "this project", "this sprint", "start it all over", "make it dark".
const notPointing =
  /\b(this|that)\s+(project|sprint|board|backlog|page|doc|workspace|week|month|year|quarter|team|app|release|list|view|time|way|weekend|morning|afternoon|evening|chat|conversation|filter|one too)\b|\bit all\b|\ball of it\b|\b(make|turn|switch|set|change) it (dark|light|darker|lighter|bigger|smaller|larger|compact|comfortable|blue|violet|purple|teal|green|orange|red|rose|pink|amber|yellow|gold|grey|gray|slate|black|indigo)\b|\bit'?s\b|\bis it\b|\bdo it\b|\bundo it\b/gi;
const pointsAtIssue = /\b(this|it|this issue|this one|this ticket|this bug|this task|this story|current issue)\b/i;

function keysIn(text: string, ctx: EngineContext, created: boolean): string[] {
  const keys = explicitKeysIn(text);
  if (keys.length) return keys;
  if (!pointsAtIssue.test(text.replace(notPointing, ""))) return [];
  if (created) return [NEW_ISSUE];
  if (ctx.currentKey) return [ctx.currentKey];
  if (ctx.lastKeys?.length) return ctx.lastKeys.slice(0, 5);
  return [];
}

const priorityWords: [RegExp, string][] = [
  [/\b(highest|urgent|critical|blocker|p0|asap)\b/i, "highest"],
  [/\b(high|important|p1)\b/i, "high"],
  [/\b(medium|normal|p2)\b/i, "medium"],
  [/\b(lowest|trivial|p4)\b/i, "lowest"],
  [/\b(low|minor|p3)\b/i, "low"],
];

function priorityIn(text: string): string | undefined {
  for (const [pattern, value] of priorityWords) if (pattern.test(text)) return value;
  return undefined;
}

const typeWords: [RegExp, string][] = [
  [/\bbugs?\b|\bdefects?\b/i, "bug"],
  [/\bepics?\b/i, "epic"],
  [/\bstor(y|ies)\b/i, "story"],
  [/\bsub-?tasks?\b/i, "subtask"],
  [/\btasks?\b|\btodos?\b|\bchores?\b/i, "task"],
];

function typeIn(text: string): string | undefined {
  for (const [pattern, value] of typeWords) if (pattern.test(text)) return value;
  return undefined;
}

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Map loose words to a workflow status name. */
function statusIn(text: string, statuses: string[]): string | undefined {
  const t = text.toLowerCase();
  const exact = [...statuses].sort((a, b) => b.length - a.length).find((name) => new RegExp(`\\b${escape(name.toLowerCase())}\\b`).test(t));
  if (exact) return exact;
  const find = (pattern: RegExp) => statuses.find((name) => pattern.test(name));
  if (/\b(done|complete[d]?|finished|closed|close|resolved|shipped|fixed)\b/.test(t)) return find(/done|complete|closed/i);
  if (/\b(review|reviewing|qa|testing)\b/.test(t)) return find(/review|qa|test/i);
  if (/\b(in progress|doing|started|start|working on|wip)\b/.test(t)) return find(/progress|doing/i);
  if (/\b(to ?do|reopen(ed)?|not started|open|backlog)\b/.test(t)) return find(/to ?do|open|backlog/i);
  if (/\bblocked\b/.test(t)) return find(/blocked/i);
  return undefined;
}

const days = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const numberWords: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, couple: 2, few: 3 };
const amount = (word: string) => (/^\d+$/.test(word) ? Number(word) : (numberWords[word.toLowerCase()] ?? NaN));

/** Due dates people write: today, tomorrow, friday, next week, in 3 days, nov 30, 2026-12-01. */
export function dateIn(text: string, today = new Date()): string | undefined {
  const t = text.toLowerCase();
  const iso = /\b(\d{4}-\d{2}-\d{2})\b/.exec(t);
  if (iso) return iso[1];
  const base = new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()));
  const add = (n: number) => new Date(base.getTime() + n * 86400000).toISOString().slice(0, 10);
  if (/\btoday\b|\beod\b|end of (the )?day|\btonight\b/.test(t)) return add(0);
  if (/\bday after tomorrow\b/.test(t)) return add(2);
  if (/\btomorrow\b/.test(t)) return add(1);
  if (/\bnext week\b/.test(t)) return add(7);
  if (/\bend of (the )?week\b|\bthis week\b/.test(t)) return add((5 - base.getUTCDay() + 7) % 7);
  if (/\bend of (the )?month\b/.test(t)) return new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
  if (/\bnext month\b/.test(t)) return new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + 1, base.getUTCDate())).toISOString().slice(0, 10);
  const inDays = /\bin (\d{1,2}|a|one|two|three|four|five|six|seven|eight|nine|ten|a couple of|a few) days?\b/.exec(t);
  if (inDays) return add(amount(inDays[1]!.replace(/^a (couple|few) of$/, "$1")));
  const inWeeks = /\bin (\d|a|one|two|three|four) weeks?\b/.exec(t);
  if (inWeeks) return add(amount(inWeeks[1]!) * 7);
  const day = days.findIndex((name) => new RegExp(`\\b(by |on |due |next |this )?${name}\\b`).test(t));
  if (day >= 0) return add(((day - base.getUTCDay() + 7) % 7) || 7);
  const md = new RegExp(`\\b(${months.join("|")})[a-z]*\\.? (\\d{1,2})(?:st|nd|rd|th)?\\b`).exec(t) ?? new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)? (?:of )?(${months.join("|")})[a-z]*\\b`).exec(t);
  if (md) {
    const [monthWord, dayWord] = /^\d/.test(md[1]!) ? [md[2]!, md[1]!] : [md[1]!, md[2]!];
    const month = months.indexOf(monthWord.slice(0, 3));
    let year = base.getUTCFullYear();
    if (Date.UTC(year, month, Number(dayWord)) < base.getTime()) year += 1;
    return new Date(Date.UTC(year, month, Number(dayWord))).toISOString().slice(0, 10);
  }
  return undefined;
}

/** "by a week", "by 3 days", "2 weeks later": a number of days, or undefined. */
function shiftIn(text: string): number | undefined {
  const match = /\bby (\d{1,3}|a|an|one|two|three|four|five|six|seven|eight|nine|ten|a couple of|a few) (days?|weeks?)\b|\b(\d{1,3}|a|one|two|three) (days?|weeks?) (later|earlier|more|sooner)\b/i.exec(text);
  if (!match) return undefined;
  const n = amount((match[1] ?? match[3])!.replace(/^a (couple|few) of$/, "$1"));
  const unit = (match[2] ?? match[4])!;
  if (!Number.isFinite(n)) return undefined;
  const sign = /\b(earlier|sooner|forward|pull(ed)? in|bring (it )?forward|shorten|move up)\b/i.test(text) ? -1 : 1;
  return sign * n * (/week/i.test(unit) ? 7 : 1);
}

/** In a filter, "me" only when the words are about whose work it is: "my bugs", "assigned to me", "do I have". */
const mineFilter = (t: string) => /\b(my|mine|assigned to me|for me|on me|i own|i'?m (working on|assigned|on)|am i (working on|assigned)|do i have|have i got|i('?ve| have) (got|been assigned))\b/.test(t.replace(/\b(show|tell|give|let|remind|help|get|find) me\b/g, ""));

/** Words that say "me": not "show me" or "tell me". */
const aboutMe = (t: string) => /\b(my|mine|assigned to me|for me|i'?m|i am|i have|i've|do i|have i|did i|am i|on me|i own|i should|should i|i need to)\b/.test(t.replace(/\b(show|tell|give|let|remind|help|get|find) me\b/g, ""));

function personIn(text: string): string | undefined {
  if (/\b(to|for) (me|myself)\b|\bassign(ed)? (it )?to me\b|\bmine\b|\bi'?ll take\b|\bi'?ll (do|handle|own)\b|\bi'?m on\b|\bi'?ve got\b|\blet me take\b/i.test(text)) return "me";
  if (/\bunassign|\bto nobody\b|\bno one\b|\bnobody\b/i.test(text)) return "nobody";
  const at = /@([a-z0-9_-]{2,32})/i.exec(text);
  if (at) return at[1]!.toLowerCase();
  const named = /\b(?:assign(?:ed)?(?: it| this| them)? to|give (?:it |this |them )?to|hand (?:it |this )?(?:over )?to|for|owner is|owned by)\s+([A-Z][a-z]+(?: [A-Z][a-z]+)?)/.exec(text);
  return named?.[1];
}

const accentWords: [RegExp, string][] = [
  [/\b(blue|indigo)\b/i, "blue"],
  [/\b(violet|purple)\b/i, "violet"],
  [/\b(green|emerald|teal)\b/i, "teal"],
  [/\b(orange|ember)\b/i, "orange"],
  [/\b(rose|red|pink)\b/i, "rose"],
  [/\b(amber|yellow|gold)\b/i, "amber"],
  [/\b(gr[ae]y|graphite|slate|black|mono(chrome)?)\b/i, "slate"],
];

const viewWords: [RegExp, string][] = [
  [/\bmy day\b|\btoday view\b/i, "my-day"],
  [/\bboard\b|\bkanban\b/i, "board"],
  [/\bbacklog\b/i, "backlog"],
  [/\bcalendar\b/i, "calendar"],
  [/\bworkload\b|\bcapacity\b/i, "workload"],
  [/\bgoals?\b|\bokrs?\b/i, "goals"],
  [/\breports?\b|\bburn ?down\b|\bburn ?up\b|\bcharts?\b|\banalytics\b|\bvelocity chart\b|\bcycle time\b/i, "reports"],
  [/\btriage\b/i, "triage"],
  [/\btrash\b|\bbin\b|\bdeleted (items|issues|stuff)\b/i, "trash"],
  [/\bissues?\b|\btickets?\b|\blist\b/i, "issues"],
  [/\bsprints?\b/i, "sprints"],
  [/\broadmap\b|\btimeline\b|\bgantt\b/i, "roadmap"],
  [/\breleases?\b|\bversions\b/i, "releases"],
  [/\bpages\b|\bhandbook\b|\bdocs\b|\bwiki\b|\bknowledge base\b/i, "pages"],
  [/\binbox\b|\bnotifications?\b/i, "inbox"],
  [/\bsettings\b|\bpreferences\b/i, "settings"],
  [/\bhome\b|\bdashboard\b|\boverview\b/i, "home"],
];

const sectionWords: [RegExp, string][] = [
  [/\bautomations?\b|\brules\b/i, "automations"],
  [/\bworkflow\b|\bstatuses\b|\bcolumns\b/i, "workflow"],
  [/\bpeople\b|\bmembers\b|\bteam\b/i, "people"],
  [/\blabels\b/i, "labels"],
  [/\bcustom fields?\b|\bfields\b/i, "fields"],
  [/\brecurring\b/i, "recurring"],
  [/\bassistant\b|\bai\b|\bmodel\b/i, "assistant"],
  [/\bkeyboard\b|\bshortcuts\b/i, "keyboard"],
  [/\bbackups?\b|\bexport\b|\bimport\b|\byour data\b/i, "data"],
  [/\bsync\b/i, "sync"],
  [/\bprivacy\b/i, "privacy"],
  [/\bplan\b|\bbilling\b|\bsubscription\b|\bpro\b/i, "plan"],
  [/\bprofile\b|\baccount\b/i, "you"],
  [/\babout\b|\bversion\b/i, "about"],
  [/\bproject\b/i, "project"],
];

const createVerbs = /^\s*(create|add|new|log|file|make (?:a|an|another|new|me a)\b|raise|write up|open (?:a|an|new)\b|put in|submit|report)\b/i;
const otherNouns = /\b(status(es)?|columns?|workflow|labels?|tags?|sprints?|releases?|versions?|pages?|docs?|documents?|goals?|okrs?|fields?|automations?|rules?|person|people|members?|views?|filters?|projects?|sections?|notes|wiki|meeting|minutes|spec|retro|changelog)\b/i;

/** "Create a bug: …" makes an issue; "create a label …" or "add a status …" doesn't. Whichever noun comes first decides. */
function createsIssue(text: string): boolean {
  if (createVerbs.test(text) && /["“‘'][^"”’']{3,}["”’']/.test(text)) return true;
  if (!createVerbs.test(text) && !/^(i|we) need (a|an|another) (new )?(ticket|issue|task|bug|story|epic)\b/i.test(text) && !/^(todo|to-do|task|bug|story|idea|epic)\s*:/i.test(text)) return false;
  const head = text.split(/[:\n]/)[0]!.split(/\s+/).slice(0, 7).join(" ");
  const issueAt = head.search(issueNouns);
  const otherAt = head.search(otherNouns);
  if (otherAt >= 0 && (issueAt < 0 || otherAt < issueAt)) return false;
  // "make a …" and "add a …" need an issue word; "create"/"log"/"file"/"raise" don't ("create: fix login").
  if (/^\s*(make|add|put in)\b/i.test(text) && issueAt < 0 && !text.includes(":")) return false;
  return true;
}
const issueNouns = /\b(issues?|tickets?|tasks?|bugs?|defects?|stor(y|ies)|epics?|sub-?tasks?|cards?|items?|todos?|work)\b/i;

/** Whether the sentence asks something rather than tells. Questions never change anything. */
const isQuestion = (t: string) =>
  /\?\s*$/.test(t) ||
  /^(what|what's|whats|which|who|who's|whose|when|where|why|how|is|are|was|were|will|would|can i|could i|do|does|did|should|shall|have|has|any|anything)\b/.test(t);

/** Pull an issue summary out of "create a bug: login fails on Safari, high priority, for @priya". */
function summaryFrom(text: string): string {
  let rest = text
    .replace(/^\s*(please\s+)?(can you\s+|could you\s+)?(i|we) need (a|an|another) (new )?(ticket|issue|task|bug|story|epic) (for|to|about)\s+/i, "")
    .replace(/^\s*(please\s+)?(can you\s+|could you\s+)?(create|add|new|log|file|make|open|raise|write up|put in|submit|report)\s+(me\s+)?(an?\s+|another\s+|the\s+)?(new\s+)?(bug|task|story|epic|sub-?task|issue|ticket|todo|to-do|item|card)?\s*(called|named|titled|saying|that says|for|about|to|that)?\s*[:\-–]?\s*/i, "")
    .replace(/^\s*(todo|to-do|task|bug|story|idea|epic)\s*:\s*/i, "")
    .replace(/^\s*(that|where|saying|about how)\s+/i, "")
    .trim();
  // Trailing modifiers become fields, not words in the title.
  const cut =
    /[,;]?\s*(\b(assign(ed)? to|for @|for me\b|due\b|by (today|tomorrow|tonight|monday|tuesday|wednesday|thursday|friday|saturday|sunday|next|the end|end of)|(highest|high|medium|low|lowest|urgent|critical) priority|priority (highest|high|medium|low|lowest)|\d+\s*(points?|pts)\b|(in|to|into) (the )?(current|next|this) sprint|(in|to|into) (the )?backlog|labell?ed|tag(ged)? (with|as)|under [A-Za-z][A-Za-z0-9]{1,9}-\d+)|@[a-z])/i.exec(rest);
  if (cut && cut.index > 3) rest = rest.slice(0, cut.index);
  return rest.replace(/^["“'‘]+|["”'’.]+$/g, "").trim().replace(/^./, (c) => c.toUpperCase());
}

function labelsIn(text: string): string[] | undefined {
  // "tag HER-5 with web", "label it as auth and ui", "labelled web": the words after, not the issue key.
  const cleaned = text.replace(KEY, " ").replace(/\b(it|this|them)\b/gi, " ").replace(/\s+/g, " ");
  const match = /\b(?:label(?:l?ed)?|tag(?:ged)?)\s+(?:with\s+|as\s+)?["“]?([#\w-]+(?:\s*(?:,|and)\s*[#\w-]+)*)/i.exec(cleaned);
  if (!match) return undefined;
  const found = match[1]!.split(/\s*(?:,|\band\b)\s*/).map((label) => label.replace(/^#/, "")).filter((label) => label && !/^(with|as|the|a|an|to|from|called)$/i.test(label));
  return found.length ? found : undefined;
}

function sprintIn(text: string): string | undefined {
  if (/\b(current|this|active) sprint\b/i.test(text)) return "current";
  if (/\bnext sprint\b/i.test(text)) return "next";
  if (/\b(to|in|into|back to) (the )?backlog\b|\bout of (the )?sprint\b|\b(remove|take|pull)\b.*\bfrom (the )?(current |active )?sprint\b/i.test(text)) return "backlog";
  const named = /\b(?:to|in|into)\s+(sprint\s+\d+|"[^"]+"\s+sprint)\b/i.exec(text)?.[1];
  return named ? named.replace(/^sprint/i, "Sprint").replace(/"/g, "") : undefined;
}

function pointsIn(text: string): number | undefined {
  const match = /\b(\d{1,3})\s*(points?|pts|sp)\b/i.exec(text) ?? /\b(?:estimate|points?)\s*(?:at|to|=|:|of)?\s*(\d{1,3})\b/i.exec(text);
  return match ? Number(match[1]) : undefined;
}

/** "2 hours", "1h 30m", "45 minutes", "half an hour", "a day" → "2h", "1h 30m", "45m", "30m", "1d". */
function durationIn(text: string): string | undefined {
  const t = text.toLowerCase();
  if (/\bhalf an hour\b/.test(t)) return "30m";
  if (/\ban hour and a half\b/.test(t)) return "1h 30m";
  const parts: string[] = [];
  for (const match of t.matchAll(/\b(\d+(?:\.\d+)?|an?|one|two|three|four|five|six|seven|eight)\s*(d|days?|h|hrs?|hours?|m|mins?|minutes?)\b/g)) {
    const n = /^\d/.test(match[1]!) ? match[1]! : String(amount(match[1]!));
    const unit = match[2]!.startsWith("d") ? "d" : match[2]!.startsWith("h") ? "h" : "m";
    parts.push(`${n}${unit}`);
  }
  return parts.length ? parts.join(" ") : undefined;
}

/** "the How we work page", "page called X", "“X”", "X page": the page a sentence names. */
function pageTitleIn(text: string): string | undefined {
  const quoted = /["“]([^"”]+)["”]/.exec(text)?.[1];
  if (quoted) return quoted.trim();
  const called = /\b(?:page|doc|document|note)\s+(?:called|titled|named)\s+(.+?)(?:\s+(?:to|into|under|as|private|public)\b.*)?$/i.exec(text)?.[1];
  if (called) return called.trim();
  const the = /\bthe\s+(.+?)\s+(?:page|doc|document)\b/i.exec(text)?.[1];
  if (the && !/^(this|that|current|open)$/i.test(the)) return the.trim();
  const page = /\b(?:page|doc)\s+(?!about|for|on|with|from|into|to|under)([A-Z0-9][^,.:;]*?)(?:\s+(?:to|into|under|as|private|public|is|says)\b.*)?$/.exec(text)?.[1];
  if (page) return page.trim();
  return undefined;
}

const verbs = "move|mark|assign|unassign|set|create|add|make|switch|change|open|go|start|complete|archive|plan|comment|label|close|delete|remove|restore|rename|link|unlink|log|give|put|tag|show|list|find|tell|write|draft|watch|vote|clone|reopen|finish|then";
// After a comma, only these start a new request: ", label auth" in "create a bug: …, label auth" is still the same one.
const commaVerbs = "move|mark|assign|unassign|create|close|delete|archive|restore|rename|comment|reopen|finish|start|complete|open|show|list|find|then|switch|plan|link|unlink";

/** Split "move HER-1 to done, then assign HER-2 to @jules" into separate requests. */
function clauses(text: string): string[] {
  return text
    .split(
      new RegExp(
        `\\n+|;\\s*|[.?!]+\\s+(?=[A-Za-z])(?=(?:${verbs}|what|who|how|can|could|please|and|also)\\b|[A-Z])|,\\s*(?:and\\s+|then\\s+)?(?=(?:${commaVerbs})\\b)|\\s+(?:and then|then|also)\\s+|\\s+and\\s+(?=(?:${verbs})\\b)`,
        "i",
      ),
    )
    .map((part) => part.trim().replace(/[.!]+$/, ""))
    .filter(Boolean);
}

// The few verbs people mistype most, corrected only at the start of a request or right before a key.
const vocabulary = ["assign", "unassign", "delete", "remove", "archive", "restore", "create", "move", "close", "complete", "rename", "comment", "label", "update", "search", "show", "open", "plan", "start", "finish", "mark", "change", "reopen", "unarchive", "priority", "sprint", "summarize", "summarise"];
// Real words one letter from a verb above, left alone.
const realWords = new Set(["clone", "copy", "dark", "make", "made", "mode", "more", "mood", "lose", "loose", "chose", "clear", "label", "print", "spring", "sprints", "store", "stare", "start", "stars", "starts", "smart", "share", "shows", "plain", "plans", "plane", "opens", "open", "oven", "marks", "mask", "park", "mart", "moves", "movie", "remote", "removed", "deleted", "create", "created", "update", "updated", "rename", "search", "finish", "finished", "change", "changed", "chance", "closed", "closer", "clone", "watch", "vote", "link", "unlink", "rank", "accept", "decline", "snooze", "spend", "spent", "track", "draft", "write", "tell", "list", "lists", "find", "give", "put", "tag", "log", "what", "show", "save", "wipe", "move"]);

function distance(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i]![j] = Math.min(d[i]![j]!, d[i - 2]![j - 2]! + 1);
    }
  }
  return d[a.length]![b.length]!;
}

export function fixTypos(text: string): string {
  return text.replace(/^(\s*(?:please\s+|pls\s+|can you\s+)?)([a-z]{4,})\b|\b([a-z]{4,})(?=\s+[A-Za-z][A-Za-z0-9]{1,9}-\d+\b)/gi, (whole, lead: string | undefined, first: string | undefined, before: string | undefined) => {
    const word = (first ?? before)!;
    const lower = word.toLowerCase();
    if (vocabulary.includes(lower) || realWords.has(lower)) return whole;
    // Short words: only swapped letters ("mvoe"); longer ones: one letter off ("delte", "assing").
    const swapped = (item: string) => item.length === lower.length && [...item].sort().join("") === [...lower].sort().join("");
    const best = vocabulary.find((item) => Math.abs(item.length - lower.length) <= 1 && distance(item, lower) === 1 && (lower.length >= 5 || swapped(item)));
    if (!best) return whole;
    return first !== undefined ? `${lead ?? ""}${best}` : best;
  });
}

/**
 * Describe "all open bugs assigned to me in review" in the filter language
 * (C8): "type:bug is:open assignee:me status:"In review"". Empty when the
 * words name no filter at all.
 */
export function queryFrom(text: string, ctx: EngineContext): string {
  const t = text.toLowerCase();
  const terms: string[] = [];
  const type = typeIn(t.replace(/\b(issues?|tickets?|items?|cards?|work|things)\b/g, ""));
  if (type) terms.push(`type:${type}`);
  if (/\b(unassigned|nobody'?s|not assigned|no (one|assignee|owner)|without an? (assignee|owner))\b/.test(t)) terms.push("is:unassigned");
  else if (mineFilter(t)) terms.push("assignee:me");
  else {
    const who =
      /@([a-z0-9_-]{2,32})/i.exec(text)?.[1] ??
      /\b(?:assigned to|owned by|for|belonging to)\s+([A-Z][a-z]+)\b/.exec(text)?.[1] ??
      /\b(?:assigned to|owned by|belonging to)\s+([a-z][a-z0-9_-]{1,31})\b/i.exec(text)?.[1] ??
      /\b([A-Z][a-z]+)'s\b/.exec(text)?.[1] ??
      /\bwhat(?:'s| is) ([A-Za-z]+) (?:working on|doing|up to)\b/i.exec(text)?.[1];
    if (who && !/^(everyone|everybody|the|team|people|anyone|this|that|it)$/i.test(who)) terms.push(`assignee:${who.toLowerCase()}`);
  }
  if (/\bi (did|have done)\b|\bdid i\b/.test(t) && !terms.includes("assignee:me")) terms.push("assignee:me");
  const priority = /\b(highest|high|medium|low|lowest|urgent|critical)[- ]priority\b|\bpriority (highest|high|medium|low|lowest)\b|\b(p[0-4])\b|\b(urgent|critical)\b/.exec(t);
  if (priority) {
    const word = (priority[1] ?? priority[2] ?? priority[3] ?? priority[4])!;
    terms.push(`priority:${word === "urgent" || word === "critical" ? "highest" : word}`);
  }
  const label = /#([\w-]+)/.exec(text)?.[1] ?? /\b(?:label(?:l?ed)?|tagged(?: with)?|with (?:the )?label)\s+["“]?([\w-]+)/i.exec(text)?.[1];
  if (label && !/^(with|as|the)$/i.test(label)) terms.push(`label:${label.toLowerCase()}`);
  if (/\b(current|this|active) sprint\b/.test(t)) terms.push("sprint:current");
  else if (/\b(in|from|on) (the )?backlog\b|\bnot in a sprint\b|\bbacklog (items|issues)\b/.test(t)) terms.push("sprint:none");
  if (/\b(overdue|late|past due|behind schedule)\b/.test(t)) terms.push("is:late");
  else if (/\bdue (today)\b/.test(t)) terms.push("due:today");
  else if (/\bdue tomorrow\b/.test(t)) terms.push("due:tomorrow");
  else if (/\bdue (this week|soon|in the next (7|seven) days|within a week)\b|\bdue before (the )?(end of the )?week\b/.test(t)) terms.push("due<7d");
  else if (/\b(no|without an?) (due date|deadline)\b/.test(t)) terms.push("due:none");
  if (/\b(no|without) (points|estimates?)\b|\bunestimated\b|\bnot estimated\b/.test(t)) terms.push("points:none");
  const finished = /\b(done|finish(ed)?|closed|complet(ed)|resolved|ship(ped)?|fixed)\b/.test(t);
  if (finished) terms.push("is:done");
  else if (/\b(open|unfinished|not done|outstanding|remaining|left|active)\b/.test(t) && !/\bleft in\b/.test(t)) terms.push("is:open");
  else {
    const named = [...ctx.statuses].sort((a, b) => b.length - a.length).find((name) => new RegExp(`\\b${escape(name.toLowerCase())}\\b`).test(t) && !/^(done|to ?do)$/i.test(name));
    if (named) terms.push(`status:"${named.toLowerCase()}"`);
    else if (/\bin review\b|\bin qa\b|\bbeing reviewed\b|\bwaiting for review\b/.test(t)) terms.push("status:review");
    else if (/\bin progress\b|\bstarted\b|\bbeing worked on\b|\bworking on\b|\bdoing\b/.test(t)) terms.push("status:progress");
    else if (/\b(to ?do|not started|haven'?t started)\b/.test(t)) terms.push(`status:"to do"`);
  }
  if (/\b(this week|last 7 days|past week|lately|recently)\b/.test(t) && (finished || /\b(changed|updated|touched|created)\b/.test(t))) terms.push("updated<7d");
  else if (/\btoday\b/.test(t) && (finished || /\b(changed|updated|touched)\b/.test(t))) terms.push("updated<1d");
  const about = /\b(?:about|mentioning|containing|that mention|with the word|related to)\s+["“]?([^"”,?]+?)["”]?(?=$|,|\?| to | as | from | in )/i.exec(text)?.[1];
  if (about && !/^(me|my|it|this)$/i.test(about.trim())) terms.push(`"${about.trim().toLowerCase()}"`);
  return [...new Set(terms)].join(" ");
}

/** Wiping the slate: "clear everything", "delete all in this project", "start fresh". */
function clearRequest(text: string, t: string, keys: string[], ctx: EngineContext): ToolCall | null {
  if (keys.length) return null;
  // Clearing something that isn't project data.
  if (/\b(filters?|search|selection|notifications?|inbox|chat|conversation|messages|history|log|cache|due dates?|labels?|assignees?|points|estimates?|the (text|input|box|screen)|description|comments?)\b/.test(t)) return null;
  // Deleting the project itself, or for good, isn't something the chat does (see fallback.ts).
  if (/\b(itself|for good|permanently|forever)\b/.test(t)) return null;
  if (isQuestion(t) && !/^(can|could) you\b/.test(t)) return null;
  // "Delete everything that's done" names which issues: that's a delete by filter.
  if (queryFrom(text, ctx)) return null;
  // "Remove everything from the sprint", "delete everything assigned to sam", "delete the page called Notes":
  // the words narrow it down, so it isn't the whole project.
  if (/\b(everything|all( of)?( the)?( \w+)?)\s+(that|which|who|assigned|owned|belonging|labell?ed|tagged|due|from|on|with|by|called|named|titled|older|created|marked|under|out of)\b/.test(t) && !/\b(everything|all)\s+(in|from|on|out of) (the |this |my )?(project|workspace)\b/.test(t)) return null;
  if (/\b(from|out of|in|off) (the |this |current |next |active )*(sprint|backlog|release|board)\b/.test(t) && !/\bsprints\b/.test(t)) return null;
  if (/\b(pages?|docs?|documents?|notes?|sprint|release|label)\s+(called|named|titled)\b|["“][^"”]+["”]/.test(t)) return null;
  const fresh = /\b(start(ing)?( it all| it| this| the project| everything)? (over|fresh|afresh|anew|from scratch|again from scratch)|fresh start|clean slate|from scratch|reset (the |this )?(whole )?project|blank slate)\b/.test(t) && !/\bsprint\b/.test(t);
  const verb = /\b(clear|delete|remove|wipe|erase|reset|empty|nuke|purge|trash|get rid of|clean (out|up)|blow away|destroy|scrap)\b/.test(t);
  const scope = /\b(everything|every ?thing|all of (it|this|them)|all (the )?(data|stuff|content|things)|whole|entire|all in (this|the) project|(the|this|my) project|it all|all)\b/.test(t);
  if (!fresh && !(verb && scope)) return null;
  const parts: string[] = [];
  if (/\b(pages?|docs?|documents?|handbook|wiki|notes)\b/.test(t)) parts.push("pages");
  if (/\bsprints\b|\ball (the )?sprints?\b/.test(t)) parts.push("sprints");
  if (/\breleases\b|\ball (the )?releases?\b|\bversions\b/.test(t)) parts.push("releases");
  const mentionsIssues = issueNouns.test(t);
  if (parts.length && mentionsIssues) parts.push("issues");
  // "delete all issues" alone is a delete of issues, handled by the bulk rules.
  if (!parts.length && mentionsIssues && !fresh && !/\b(everything|whole|entire|project)\b/.test(t)) return null;
  // "delete the sprint" is one sprint, not all of them.
  if (!parts.length && /\b(sprint|release|page)\b/.test(t) && !/\b(everything|whole|entire|project|all)\b/.test(t)) return null;
  return { tool: "clear_project", args: parts.length ? { parts } : {} };
}

/** "move all bugs in review to done", "delete every done issue", "assign all unassigned bugs to me". */
function bulkRequest(text: string, t: string, keys: string[], ctx: EngineContext): ToolCall | null {
  if (keys.length || !/\b(all|every|each|everything|anything)\b/.test(t)) return null;
  if (isQuestion(t)) return null;
  const named = queryFrom(text.replace(/^\s*\w+\s+/, ""), ctx);
  if (!issueNouns.test(t) && !/\beverything (that'?s|that is|which is|in|labell?ed|tagged|assigned|due|from)\b/.test(t) && !named) return null;
  // Notes, pages and docs aren't issues.
  if (/\b(pages?|notes|docs?|documents?|wiki)\b/.test(t) && !issueNouns.test(t.replace(/\b(items?|work)\b/g, ""))) return null;
  // Only "all issues" means all: "everything assigned to sam" with no filter read is a question, not a delete of everything.
  const plainAll = /^\s*\w+(\s+out)?\s+(all|every|each|everything)(\s+(of\s+)?(the|my|our))?(\s+(issues?|tickets?|tasks?|bugs?|stor(y|ies)|epics?|items?|cards?|work|things|stuff))?(\s+(in|from|on)\s+(the|this)\s+(project|board|workspace))?\s*$/.test(t);
  const scope = named || (plainAll ? "all" : "");
  const fieldWords = /\b(due dates?|deadlines?|dates?|descriptions?|assignees?|owners?|points|estimates?|labels?|tags?|priorit(y|ies)|comments?|start dates?|parents?|links?|watchers?|votes?)\b/;
  if (/\barchive\b/.test(t)) return scope ? { tool: "archive_issues", args: { query: scope } } : null;
  const fromSprint = /\b(from|out of|off) (the )?(current |active |this |next )?sprint\b/.test(t);
  if (/\b(delete|remove|trash|get rid of|wipe|erase|clear( out)?|purge)\b/.test(t) && !fromSprint && !fieldWords.test(t)) {
    return scope ? { tool: "delete_issues", args: { query: scope } } : null;
  }
  // A change: what comes after the last " to "/" as " is the new value; before it, which issues.
  const cut = /^(.*)\s(to|as|into)\s+(.+)$/i.exec(text);
  const filterPart = cut ? cut[1]! : text;
  const target = (cut ? cut[3]! : "").trim();
  const args: Record<string, unknown> = {};
  const tt = target.toLowerCase();
  const verb = t.slice(0, 30);
  if (/\b(close|finish|complete|resolve)\b/.test(verb) && !cut) args.status = statusIn("done", ctx.statuses);
  else if (/\breopen\b/.test(verb) && !cut) args.status = statusIn("to do", ctx.statuses);
  else if (/\b(assign|give|hand)\b/.test(verb) && target) args.assignee = personIn(`to ${target}`) ?? target.replace(/^@/, "");
  else if (/\bunassign\b/.test(verb)) args.assignee = "nobody";
  else if (fromSprint && /\b(remove|take|move|pull|kick|drop|get)\b/.test(verb)) args.sprint = "backlog";
  else if (/\b(clear|remove|delete|wipe|drop|unset)\b/.test(verb) && /\b(due dates?|deadlines?)\b/.test(t)) args.due = "";
  else if (/\b(remove|take off|strip|clear)\b.*\b(labels?|tags?)\b/.test(t)) args.remove_labels = labelsIn(t.replace(/\b(remove|take off|strip|clear)\b/, "label")) ?? ["*"];
  else if (target && sprintIn(`to ${target}`)) args.sprint = sprintIn(`to ${target}`);
  else if (target && /\bpriority\b|^(highest|high|medium|low|lowest|urgent|critical)$/.test(tt)) args.priority = priorityIn(tt);
  else if (target && statusIn(tt, ctx.statuses)) args.status = statusIn(tt, ctx.statuses);
  if (/\b(push|delay|postpone|move|extend)\b.*\b(due dates?|deadlines?)\b/.test(t) && shiftIn(t)) args.due_shift_days = shiftIn(t);
  const labels = /^\s*(label|tag)\b/.test(verb) || /\b(add|put) (the )?(label|tag)\b/.test(verb) ? labelsIn(text.replace(/^\s*(label|tag)\s+(all|every)\b.*?\bwith\b/i, "labelled with")) : undefined;
  if (labels) args.add_labels = labels;
  let which = filterPart;
  // "make all bugs high priority": the priority is the change, not the filter.
  if (!Object.keys(args).length && /\b(make|set|mark|bump)\b/.test(verb)) {
    const said = /\b(highest|high|medium|low|lowest|urgent|critical)(?:[- ]priority)?\s*$/i.exec(text);
    if (said) {
      args.priority = priorityIn(said[1]!);
      which = text.slice(0, said.index);
    }
  }
  const real = Object.fromEntries(Object.entries(args).filter(([, value]) => value !== undefined));
  if (!Object.keys(real).length) return null;
  let query = queryFrom(which.replace(/^\s*\w+\s+/, "").replace(/\b(due dates?|deadlines?) by .*$/i, ""), ctx) || "all";
  // "Remove everything from the sprint" is about what's in the sprint, not every issue.
  if (real.sprint === "backlog" && fromSprint && !/\bsprint:/.test(query)) {
    if (/\bnext sprint\b/.test(t)) return null;
    query = query === "all" ? "sprint:current" : `${query} sprint:current`;
  }
  return { tool: "update_issues", args: { query, ...real } };
}

/** "HER-1 blocks HER-2", "link HER-3 to HER-4", "HER-5 is a duplicate of HER-2", "unlink HER-1 from HER-2". */
function linkRequest(t: string, keys: string[]): ToolCall | null {
  if (keys.length !== 2) return null;
  const [key, other] = keys as [string, string];
  if (/\b(unlink|remove the link|delete the link|disconnect|not (related|linked))\b/.test(t)) return { tool: "unlink_issues", args: { key, other } };
  if (/\b(is blocked by|blocked by|depends on|waits on|waiting on|needs)\b/.test(t)) return { tool: "link_issues", args: { key, link: "is_blocked_by", other } };
  if (/\bblocks\b|\bis blocking\b/.test(t)) return { tool: "link_issues", args: { key, link: "blocks", other } };
  if (/\b(duplicates|is a duplicate of|duplicate of|dupe of|same as)\b/.test(t)) return { tool: "link_issues", args: { key, link: "duplicates", other } };
  if (/\b(relates to|related to|link|connect)\b/.test(t)) return { tool: "link_issues", args: { key, link: "relates", other } };
  return null;
}

/** "Take something off an issue": a label, a person, a date, the description, a comment. Never the issue itself. */
function removeFromIssue(text: string, t: string, keys: string[]): ToolCall | null {
  if (!keys.length || !/\b(remove|delete|clear|drop|take (off|away|out)|strip|get rid of|erase|unset|wipe|take me off)\b/.test(t)) return null;
  if (/\b(my )?(last |latest )?comments?\b/.test(t) && /\b(delete|remove)\b/.test(t)) {
    // One comment at a time, and only your own: "all comments" is answered, not half-done.
    if (/\b(all|every|each)\b.*\bcomments\b|\bcomments\b.*\b(all|every)\b/.test(t)) return { tool: "delete_comment", args: { key: keys[0], all: true } };
    return { tool: "delete_comment", args: { key: keys[0] } };
  }
  if (/\b(labels?|tags?)\b/.test(t)) {
    const cleaned = t.replace(KEY, " ").replace(/\b(from|on|off|of|it|this)\b/g, " ").replace(/\s+/g, " ");
    const after = /\b(?:labels?|tags?)\s+["“#]?((?!all\b|the\b|from\b)[\w-]+(?:\s*(?:,|and)\s*[\w-]+)*)/.exec(cleaned)?.[1];
    const before = /\b(?:remove|delete|clear|drop|strip|take off|get rid of)\s+(?:the\s+)?["“#]?((?!all\b|the\b|labels?\b|tags?\b)[\w-]+)\s+(?:labels?|tags?)\b/.exec(cleaned)?.[1];
    const named = (after ?? before)?.split(/\s*(?:,|\band\b)\s*/).filter(Boolean);
    return { tool: "update_issues", args: { keys, remove_labels: named?.length ? named : ["*"] } };
  }
  if (/\b(due date|deadline|due)\b/.test(t)) return { tool: "update_issues", args: { keys, due: "" } };
  if (/\bstart date\b/.test(t)) return { tool: "update_issues", args: { keys, start: "" } };
  if (/\b(description|details|desc)\b/.test(t)) return { tool: "update_issues", args: { keys, description: "" } };
  if (/\b(points|estimate|story points)\b/.test(t)) return { tool: "update_issues", args: { keys, points: null } };
  if (/\b(parent|epic)\b/.test(t)) return { tool: "update_issues", args: { keys, parent: "none" } };
  if (/\b(release|version)\b/.test(t)) return { tool: "update_issues", args: { keys, release: "none" } };
  if (/\bgoal\b/.test(t)) return { tool: "update_issues", args: { keys, goal: "none" } };
  if (/\bsprint\b/.test(t)) return { tool: "update_issues", args: { keys, sprint: "backlog" } };
  if (/\bvote\b/.test(t)) return { tool: "vote_issue", args: { key: keys[0], on: false } };
  if (/\bwatch(ing|er)?\b/.test(t)) return { tool: "watch_issue", args: { key: keys[0], on: false } };
  if (/\b(me|myself|assignee|owner|@[a-z]|[A-Z][a-z]+ from)\b/.test(text) || /\btake me off\b/.test(t)) return { tool: "update_issues", args: { keys, assignee: "nobody" } };
  return null;
}

/** Words that say a sentence is about part of an issue, so "remove"/"delete" can't mean the whole issue. */
const partWords = /\b(labels?|tags?|assignee|owner|me|myself|due( date)?|deadline|start date|description|desc|comments?|points?|estimates?|parent|epic|sprint|release|version|links?|watch(ing|ers?)?|votes?|attachments?|files?|title|summary)\b|@[a-z]/i;

/** Admin that lives in Settings: answered by the fallback with where to go, never turned into an issue. */
const settingsOnly =
  /\b(add|create|new|rename|delete|remove|reorder)\b.{0,30}\b(status|statuses|column|workflow state)\b|\b(invite|onboard)\b|\b(add|remove|kick)\b.{0,20}\b(person|people|member|teammate|user|colleague|someone to the (team|project))\b|\b(custom field|new field|add a field)\b|\b(when(ever)?|every time|each time)\b.{3,80}\b(automatically|assign|move|set|label|notify|then)\b|\bautomat(e|ion|ically)\b|\b(export|import|back ?up|download my data)\b|\bempty (the )?trash\b/i;

/** Follow-ups to the previous answer: "same for HER-6", "and HER-7 too", "oops, I meant in progress". */
function followUp(text: string, ctx: EngineContext): { calls: ToolCall[]; correction: boolean } | null {
  const previous = (ctx.previous ?? []).filter((call) => call.tool !== "navigate");
  if (!previous.length) return null;
  const t = text.toLowerCase().trim();
  const keys = explicitKeysIn(text);
  const withKeys = (calls: ToolCall[], next: string[]) =>
    calls.map((call) => {
      const a = { ...call.args };
      if (Array.isArray(a.keys)) a.keys = next;
      else if (typeof a.key === "string") a.key = next[0];
      delete a.query;
      return { ...call, args: a };
    });
  const keyed = previous.filter((call) => Array.isArray(call.args.keys) || typeof call.args.key === "string" || typeof call.args.query === "string");
  // "same for HER-6", "do the same to HER-6 and HER-7", "HER-6 too", "also HER-6", "and HER-6".
  if (keys.length && keyed.length && /^(?:(?:and|also|now|ok|okay)\s+)?(?:(?:do |same |the same )+(?:thing )?(?:for|to|with|on)\s+|also\s+|and\s+)?(?:[A-Za-z][A-Za-z0-9]{1,9}-\d+(?:\s*(?:,|and|&)\s*)?)+(?:\s+(?:too|as well|also))?[.!]?$/i.test(t.replace(/^same (for|to|with)\s+/, "same for ")) && /\b(same|too|as well|also|and)\b|^[a-z]+-\d+/i.test(t)) {
    return { calls: withKeys(keyed, keys), correction: false };
  }
  // Corrections: "oops, I meant in progress", "no, HER-6", "actually make it high", "not HER-5, HER-6".
  const correcting = /^(no|nope|oops|whoops|sorry|actually|wait|i meant|i mean|not that|wrong one|my bad)\b[,!.\s]*/i.exec(t);
  if (!correcting) return null;
  // "Actually, what's blocked?" is a new question, not a correction.
  if (isQuestion(t)) return null;
  const rest = text.slice(correcting[0].length).replace(/^(i\s+)?(meant|mean)\s+/i, "").replace(/^(it should be|should be|make it|change it to|to)\s+/i, "").trim();
  if (!rest || isQuestion(rest.toLowerCase())) return null;
  const last = previous[previous.length - 1]!;
  const a = { ...last.args };
  if (keys.length) {
    // "not HER-5, HER-6": the last key named is the right one. Only keys and filler, nothing else.
    const leftover = rest.replace(new RegExp(KEY.source, "gi"), " ").replace(/\b(not|no|and|i|meant|mean|it'?s|it|is|was|the|one|instead|issue|ticket)\b|[,.!]/gi, " ").trim();
    if (leftover) return null;
    return { calls: withKeys([last], [keys[keys.length - 1]!]), correction: true };
  }
  // Only a bare value is a correction: "in progress", "high priority", "@sam", "friday", "a bug".
  // Anything more ("I'm done for today", "show me what's in progress") is a new request.
  const value = rest.replace(/[.!]+$/, "").replace(/^(it'?s|it is|it was|was|is|be|status|set to|move(d)? to|mark(ed)? as|as|into)\s+/i, "").trim();
  const lower = value.toLowerCase();
  const statusWords = /^(to ?do|open|backlog|reopen(ed)?|in progress|doing|started|wip|in review|review|reviewing|qa|testing|done|complete[d]?|finished|closed|resolved|shipped|fixed|blocked)$/;
  const isStatus = ctx.statuses.some((name) => name.toLowerCase() === lower) || statusWords.test(lower);
  const isPriority = /^(highest|high|medium|low|lowest|urgent|critical)( priority)?$|^priority (highest|high|medium|low|lowest)$|^p[0-4]$/.test(lower);
  const isPerson = /^(?:(?:assign(?:ed)?(?: it)? to|for|to)\s+)?(@[a-z0-9_-]{2,32}|me|myself|nobody|no one|[A-Z][a-z]+(?: [A-Z][a-z]+)?)$/.test(value) && !/^(a|an|the|it|this|that|thanks?)$/i.test(value);
  const isDate = Boolean(dateIn(lower)) && /^(?:(?:due|by|on|for)\s+)?(?:(?:next|this|the|end of|in|of)\s+)*(?:today|tonight|tomorrow|day after tomorrow|eod|end of (the )?(day|week|month)|week|month|monday|tuesday|wednesday|thursday|friday|saturday|sunday|\d{4}-\d{2}-\d{2}|[a-z]{3,9}\.? \d{1,2}(st|nd|rd|th)?|\d{1,2}(st|nd|rd|th)? (of )?[a-z]{3,9}|(\d{1,2}|a|one|two|three|four|five|six|seven|eight|nine|ten|a couple of|a few) (days?|weeks?))$/.test(lower);
  const isType = /^(a |an )?(bug|task|story|epic|sub-?task)$/.test(lower);
  if (!isStatus && !isPriority && !isPerson && !isDate && !isType) return null;
  const status = isStatus ? statusIn(value, ctx.statuses) : undefined;
  const priority = isPriority ? priorityIn(value) : undefined;
  const who = isPerson ? (personIn(`assign to ${value.replace(/^(?:(?:assign(?:ed)?(?: it)? to|for|to)\s+)/i, "")}`) ?? (/^@[\w-]+$/.test(value) ? value.slice(1).toLowerCase() : undefined)) : undefined;
  const due = isDate ? dateIn(lower) : undefined;
  const type = isType ? typeIn(lower) : undefined;
  if (last.tool === "update_issues" || last.tool === "create_issue") {
    if (status && ("status" in a || last.tool === "create_issue")) a.status = status;
    else if (priority) a.priority = priority;
    else if (due && ("due" in a || last.tool === "create_issue")) a.due = due;
    else if (who && "assignee" in a) a.assignee = who;
    else if (type && (last.tool === "create_issue" || "type" in a)) a.type = type;
    else if (status) a.status = status;
    else if (who) a.assignee = who;
    else return null;
    return { calls: [{ ...last, args: a }], correction: true };
  }
  if (last.tool === "set_theme" && /\b(light|dark|system)\b/.test(rest)) return { calls: [{ tool: "set_theme", args: { theme: /\blight\b/.test(rest) ? "light" : /\bdark\b/.test(rest) ? "dark" : "system" } }], correction: true };
  return null;
}

function one(text: string, ctx: EngineContext, created: boolean): ToolCall | ToolCall[] | null {
  const t = text.toLowerCase().trim();
  const explicit = explicitKeysIn(text);
  const keys = keysIn(text, ctx, created);
  const question = isQuestion(t);
  const creating = !explicit.length && createsIssue(text);

  // "Can I delete AB-5?", "what happens if I clear everything?": advice, not action (the fallback answers).
  if (/^(can|could|should|may) (i|we)\b|^how (do|can|would|should) (i|we)\b|^what (happens|would happen) if\b|^is it (ok|okay|safe)\b|^am i (allowed|able)\b/.test(t)) return null;
  const splitting = explicit.length === 1 && /^(break|split|divide|decompose)\b.*\binto\b.*:/i.test(text);
  const creatingUnder = splitting || (createVerbs.test(text) && explicit.length === 1 && /\b(sub-?tasks?|child|under|to|for|in)\b/i.test(text) && /\b(sub-?tasks?|tasks?|bugs?|stor(y|ies)|issues?|tickets?|items?)\b/i.test(text) && !/\b(sprint|release|label|tag|comment)\b/i.test(text));

  // Admin that belongs in Settings: let the fallback point there.
  if (!explicit.length && !creating && settingsOnly.test(text)) return null;

  // Look and feel (never when the sentence is about creating something, or names an issue).
  if (!creating && !explicit.length) {
    if (/\b(turn|switch|toggle) off (the )?dark( mode| theme)?\b|\bdark (mode|theme) off\b|\bdisable dark\b|\bno (more )?dark mode\b|\bexit dark mode\b|\blight(er)? (mode|theme)\b|switch to light|\bday mode\b|\bmake it (light|lighter|brighter)\b/.test(t)) return { tool: "set_theme", args: { theme: "light" } };
    if (/\b(turn|switch|toggle) off (the )?light( mode| theme)?\b/.test(t)) return { tool: "set_theme", args: { theme: "dark" } };
    if (/\b(dark|night)\s*(mode|theme)\b|\bmake it dark(er)?\b|^(go |switch to |turn on )?dark$|\bswitch to dark\b|\bturn on dark\b/.test(t)) return { tool: "set_theme", args: { theme: "dark" } };
    if (/\b(match|follow|same as) (my |the )?(mac|system|os|computer)\b|\bauto(matic)? theme\b/.test(t)) return { tool: "set_theme", args: { theme: "system" } };
    if (/\b(reset|normal|default)\b.*\b(font|text) size\b|\b(font|text) size\b.*\b(reset|normal|default)\b|\bnormal (font|text)\b/.test(t)) return { tool: "set_text_size", args: { size: "normal" } };
    if (/\b(font|text|letters|type|everything)\b.*\b(bigger|larger|increase|zoom in|up)\b|\b(bigger|larger|increase|zoom in)\b.*\b(font|text|letters|type)\b/.test(t))
      return { tool: "set_text_size", args: { size: /\b(much|a lot|way|huge|very|even)\b/.test(t) ? "larger" : "large" } };
    if (/\b(font|text|letters|type)\b.*\b(smaller|decrease|zoom out|down)\b|\b(smaller|decrease|zoom out)\b.*\b(font|text|letters|type)\b/.test(t)) return { tool: "set_text_size", args: { size: "small" } };
    if (/\b(compact|denser|tighter|condensed|fit more)\b/.test(t) && !issueNouns.test(t)) return { tool: "set_density", args: { density: "compact" } };
    if (/\b(comfortable|spacious|roomier|more space|less cramped)\b/.test(t) && !issueNouns.test(t)) return { tool: "set_density", args: { density: "comfortable" } };
    if (/\b(accent|colou?r|theme colou?r|make it|change it to|use)\b/.test(t) && !/\blabel\b/.test(t)) {
      for (const [pattern, accent] of accentWords) if (pattern.test(t)) return { tool: "set_accent", args: { accent } };
    }
    if (/\b(collapse|hide|close|expand|show|open|toggle)\b.*\bsidebar\b/.test(t)) return { tool: "toggle_sidebar", args: {} };
  }

  // Bringing things back.
  if (/\b(unarchive|un-archive)\b/.test(t)) return { tool: "unarchive_issues", args: explicit.length ? { keys: explicit } : { all: true } };
  if (/\b(restore|undelete|un-delete|bring back|recover|get back)\b/.test(t) && !/\b(older|previous|earlier|last) version\b/.test(t)) {
    if (explicit.length) return { tool: "restore_from_trash", args: { keys: explicit } };
    const page = /\bpage\s+(?:called\s+|titled\s+)?["“]?([^"”]+?)["”]?$/i.exec(text)?.[1];
    if (page) return { tool: "restore_from_trash", args: { pages: [page] } };
    return { tool: "restore_from_trash", args: { all: true } };
  }

  // Wiping the project, and changes to many issues at once.
  const cleared = clearRequest(text, t, explicit, ctx);
  if (cleared) return cleared;
  const bulk = bulkRequest(text, t, explicit, ctx);
  if (bulk) return bulk;

  // Two issues: links.
  const linked = linkRequest(t, explicit);
  if (linked) return linked;

  // Taking something off an issue, before anything can read "remove" as deleting it.
  const removal = removeFromIssue(text, t, keys);
  if (removal) return removal;

  // Comments: on an issue or a page; mentions.
  const commentMatch = /\b(?:comment|reply|respond|note|write)\s+(?:on|to)?\s*(?:[A-Za-z][A-Za-z0-9]{1,9}-\d+|this|it)\s*[:\-,]?\s*(?:saying|that|with)?\s*(.+)$/i.exec(text);
  if (commentMatch && keys.length && !/\b(page|doc)\b/i.test(text.slice(0, 30))) return { tool: "comment", args: { key: keys[0], text: commentMatch[1]!.trim().replace(/^["“]|["”]$/g, "") } };
  const mention = /^(?:@?mention|ping|notify|tell|ask|let)\s+@?([A-Za-z][\w-]+)\s+(?:on|about|in)?\s*(?:[A-Za-z][A-Za-z0-9]{1,9}-\d+|this|it)?\s*(?:know\s+)?(?:to\s+|that\s+)?(.*)$/i.exec(text);
  if (mention && keys.length === 1 && !/^(me|us|everyone)$/i.test(mention[1]!)) {
    const rest = mention[2]!.replace(KEY, "").trim().replace(/^(to|that|about)\s+/i, "");
    return { tool: "comment", args: { key: keys[0], text: `@${mention[1]} ${rest ? rest.replace(/^./, (c) => c.toLowerCase()) : "can you take a look?"}`.trim() } };
  }
  const pageComment = /\bcomment\s+on\s+(?:the\s+)?(?:page\s+)?["“]?(.+?)["”]?(?:\s+page)?\s*[:\-]\s*(.+)$/i.exec(text);
  if (pageComment && !explicit.length) return { tool: "comment", args: { page: /^(this|this page|it)$/i.test(pageComment[1]!) && ctx.currentPage ? ctx.currentPage : pageComment[1]!.trim(), text: pageComment[2]!.trim() } };

  // Questions about one issue.
  if (keys.length === 1 && !creatingUnder) {
    if (/\bcatch (me )?up\b|\bwhat (happened|changed)\b|\bwhat'?s new\b|\bany(thing)? new\b|\bany updates?\b|\bhistory\b/.test(t)) {
      const daysBack = /\b(today|since yesterday|yesterday)\b/.test(t) ? 1 : /\b(\d{1,2})\s*days?\b/.exec(t)?.[1] ? Number(/\b(\d{1,2})\s*days?\b/.exec(t)![1]) : /\bmonth\b/.test(t) ? 30 : 7;
      return { tool: "catch_up", args: { key: keys[0], days: daysBack } };
    }
    if (/\b(duplicates? of|similar to|look(s)? like|is there (already )?(an|a) (issue|ticket) (for|like))\b/.test(t)) return { tool: "similar_issues", args: { key: keys[0] } };
    const asks =
      /^(tell me (more )?about|what('s| is| was| are)|who('s| is| has| owns)?|when|which|how|is|does|has|are|explain|describe|details|summar(y|ize|ise)|give me (the )?(details|rundown|summary)|show (me )?(the )?(details|comments|subtasks|description|history|info))\b/.test(t) ||
      /\bwhat('s| is) (going on|happening|the (status|deal|story)) (with|on)\b/.test(t);
    const changing = /\b(move|mark|assign|set|change|make|put|rename|add|close|reopen|start|finish|delete|archive|remove|give)\b/.test(t.replace(/^(what|who|when|how|is|does)\b.*$/, ""));
    if ((asks || question) && !changing) return { tool: "issue_details", args: { key: keys[0] } };
  }

  // Sprints.
  if (/\bsprint\b/.test(t) && !explicit.length) {
    const which = /\bnext sprint\b/.test(t) ? "next" : /\b(sprint \d+)\b/i.exec(text)?.[1]?.replace(/^sprint/i, "Sprint") ?? "current";
    const rename = /\brename (?:the )?(?:current |next |this )?sprint(?: \d+)?\s+(?:to|as)\s+["“]?(.+?)["”]?$/i.exec(text)?.[1] ?? /\bcall (?:the )?(?:current |next |this )?sprint\s+["“]?(.+?)["”]?$/i.exec(text)?.[1];
    if (rename) return { tool: "update_sprint", args: { sprint: which, name: rename.trim() } };
    const goal = /\b(?:set|change|update|make)\s+(?:the\s+)?(?:(?:current|next|this)\s+)?sprint(?:'s)? goal\s+(?:to|as)?\s*[:\-]?\s*["“]?(.+?)["”]?$/i.exec(text)?.[1] ?? /^sprint goal\s*[:\-]\s*(.+)$/i.exec(text)?.[1] ?? /\bthe goal (?:of|for) (?:the )?sprint (?:is|to)\s+(.+)$/i.exec(text)?.[1];
    if (goal && !question) return { tool: "update_sprint", args: { sprint: which, goal: goal.trim() } };
    if (/\b(extend|lengthen|shorten|add)\b/.test(t) && shiftIn(t.replace(/^add (\w+ \w+) to/, "by $1")) && !question) {
      const n = shiftIn(t.replace(/^add (\w+ \w+) to/, "by $1"))!;
      return { tool: "update_sprint", args: { sprint: which, extend_days: /\bshorten\b/.test(t) ? -Math.abs(n) : Math.abs(n) } };
    }
    if (/\b(sprint (ends?|finishes)|end the sprint on|move the sprint end)\b/.test(t) && dateIn(text) && !question) return { tool: "update_sprint", args: { sprint: which, ends: dateIn(text) } };
    if (/\b(delete|remove|cancel|drop|scrap)\b.*\bsprint\b/.test(t) && !/\b(from|out of)\b/.test(t) && !/\ball (the )?sprints\b/.test(t)) return { tool: "delete_sprint", args: { sprint: which === "current" ? "next" : which } };
    if (/^(?:please\s+)?(?:can you\s+)?(create|add|new|make|set up|plan a new|start a new)\b.*\bsprint\b/.test(t) && !/\bplan\b.*\bwith\b/.test(t)) {
      const name = /\b(?:called|named)\s+["“]?([^"”,]+)["”]?/i.exec(text)?.[1]?.trim();
      const weeks = /\b(\d|one|two|three|four)\s*(?:-\s*)?weeks?\b/.exec(t)?.[1];
      const goalText = /\bgoal(?: is| of)?[:\s]+(.+)$/i.exec(text)?.[1]?.trim();
      return { tool: "create_sprint", args: { ...(name ? { name } : {}), ...(weeks ? { weeks: amount(weeks) } : {}), ...(goalText ? { goal: goalText } : {}) } };
    }
    if (/\b(plan|fill|load)\b.*\bsprint\b/.test(t) && !question) {
      const budget = /\b(\d{1,3})\s*(points?|pts)\b/.exec(t)?.[1];
      return { tool: "plan_sprint", args: { sprint: /\b(current|this|active)\b/.test(t) ? "current" : "next", points: budget ? Number(budget) : 20 } };
    }
    if (/\b(start|begin|kick off|launch)\b.*\bsprint\b/.test(t) && !question) return { tool: "start_sprint", args: { sprint: which === "current" ? "next" : which } };
    if (/\b(complete|finish|close|end|wrap up)\b.*\bsprint\b/.test(t) && !question && !/\bon time\b/.test(t)) return { tool: "complete_sprint", args: { unfinished: /\bnext\b/.test(t) ? "next" : "backlog" } };
    if (/\b(goal|points? (left|remaining)|how many points|on track|on time|finish (it|the sprint)|going|progress|burn ?down|velocity|status)\b/.test(t) || question) {
      if (/\bvelocity\b/.test(t)) return { tool: "summarize", args: { scope: "velocity" } };
      if (/\bwhat('s| is)( left)? in (the )?(current|this|active) sprint\b|\b(issues|tickets|work) in (the )?(current|this) sprint\b/.test(t)) return { tool: "search_issues", args: { query: "sprint:current" } };
      if (/^(open|go to|show( me)?|take me to)\b/.test(t) && /\bburn ?down\b/.test(t)) return { tool: "navigate", args: { view: "reports" } };
      return { tool: "summarize", args: { scope: "sprint" } };
    }
  }
  if (keys.length && /\b(sprint)\b/.test(t) && /\b(add|put|move|plan|include|pull)\b/.test(t) && sprintIn(text)) return { tool: "update_issues", args: { keys, sprint: sprintIn(text) } };

  // Releases.
  if (!explicit.length && /\b(release|released|version|unreleased)\b/.test(t) && !/\brelease notes?\b|\bchangelog\b/.test(t)) {
    const marked = /\b(?:mark|set)\s+["“]?(v?[\w.\-]+?)["”]?\s+(?:as\s+)?(?:released|shipped|out|live|done|unreleased|not released)\b/i.exec(text)?.[1] ?? /\b(?:we\s+)?(?:released|shipped)\s+["“]?(v?\d[\w.\-]*)["”]?/i.exec(text)?.[1] ?? /^["“]?(v?\d[\w.\-]*)["”]?\s+(?:is|went)\s+(?:out|live|released|shipped)\b/i.exec(text)?.[1];
    const name = marked ?? /\b(?:release|version)\s+(?:called\s+|named\s+)?["“]?(v?\d[\w.\-]*|[A-Z][\w.\- ]*?)["”]?(?=$|\s+(?:as|is|for|on|due|to|out)\b|[,?.])/i.exec(text)?.[1]?.trim() ?? /\b(?:called|named)\s+["“]?([^"”,]+)["”]?/i.exec(text)?.[1]?.trim();
    if (/\bwhat('s| is| are)\b.*\b(in|on|left)\b|\bwhat'?s left\b|\bstatus of\b|\bhow('s| is)\b/.test(t)) return { tool: "summarize", args: { scope: "release", release: name ?? "next" } };
    if (/^(?:please\s+)?(?:can you\s+)?(create|add|new|make|set up|plan|start)\b/.test(t) && name) {
      const date = /\b(for|on|due|by|ships?|shipping)\b/.test(t) ? dateIn(text) : undefined;
      return { tool: "create_release", args: { name, ...(date ? { date } : {}) } };
    }
    if (/\b(unrelease|not released|un-release|mark .* as unreleased)\b/.test(t) && name) return { tool: "update_release", args: { release: name, released: false } };
    if ((/\b(mark|set)\b.*\b(released|shipped|out|done|live)\b|\bwe (released|shipped)\b|\b(is|are) (out|live|shipped|released)\b|\b(ship|publish) (the )?(release|version)\b/.test(t)) && !question) return { tool: "update_release", args: { release: name ?? "next", released: true } };
    const renamed = /\brename (?:the )?(?:release|version)\s+["“]?(.+?)["”]?\s+(?:to|as)\s+["“]?(.+?)["”]?$/i.exec(text);
    if (renamed) return { tool: "update_release", args: { release: renamed[1]!.trim(), name: renamed[2]!.trim() } };
    if (/\b(move|push|change|set)\b.*\b(date|to)\b/.test(t) && name && dateIn(text) && !question) return { tool: "update_release", args: { release: name, date: dateIn(text) } };
    if (/\b(delete|remove|cancel|drop)\b/.test(t) && name && !question) return { tool: "delete_release", args: { release: name } };
  }
  if (keys.length && /\b(release|version|v\d)\b/i.test(t) && /\b(add|put|move|target|assign|for|in|into|to)\b/.test(t) && !/\brelease notes\b/.test(t)) {
    const name = /\b(?:release|version)\s+["“]?([\w.\-]+)["”]?/i.exec(text)?.[1] ?? /\b(v?\d+(?:\.\d+)+)\b/.exec(text)?.[1];
    if (name && !/^(notes?)$/i.test(name)) return { tool: "update_issues", args: { keys, release: /^(next|upcoming)$/i.test(name) ? "next" : name } };
  }

  // Goals.
  if (!explicit.length && /^(?:please\s+)?(?:can you\s+)?(create|add|new|set|make)\b.*\b(goal|okr|objective)\b/.test(t) && !/\bsprint goal\b/.test(t)) {
    const title = /\b(?:goal|okr|objective)\s*(?:called|named|to|of|:|-)\s*["“]?(.+?)["”]?$/i.exec(text)?.[1]?.replace(/\s+(?:for|in)\s+q[1-4](?:\s+\d{4})?$/i, "").trim();
    const q = /\bq([1-4])(?:\s+(\d{4}))?\b/i.exec(text);
    const year = q?.[2] ?? String(new Date().getFullYear() + (q && Number(q[1]) < Math.floor(new Date().getMonth() / 3) + 1 ? 1 : 0));
    if (title) return { tool: "create_goal", args: { title, ...(q ? { quarter: `${year}-Q${q[1]}` } : {}) } };
  }
  if (keys.length && /\b(counts? towards|contributes? to|link(ed)? to (the )?goal|part of (the )?goal|for (the )?goal|under (the )?goal)\b/.test(t)) {
    const goal = /\b(?:counts? towards|contributes? to|goal)\s+(?:the\s+)?(?:goal\s+)?["“]?(.+?)["”]?$/i.exec(text)?.[1];
    if (goal) return { tool: "update_issues", args: { keys, goal: goal.trim() } };
  }

  // A spec for an issue.
  if (/\b(spec|design doc|prd|requirements doc|one-pager)\b/.test(t) && /\b(write|draft|create|make|start)\b/.test(t) && keys.length === 1) return { tool: "draft", args: { kind: "spec", key: keys[0] } };

  // Saved views (before reading, which would take "my open bugs" as a search).
  const savedView = /\bsave\s+(.+?)\s+as\s+(?:a\s+)?(?:view|filter)?\s*(?:called|named)?\s*["“]?(.+?)["”]?$/i.exec(text);
  if (savedView && !explicit.length) {
    const query = queryFrom(savedView[1]!, ctx);
    if (query) return { tool: "save_view", args: { name: savedView[2]!.trim(), query } };
  }

  // Pages.
  if (!explicit.length) {
    const named = pageTitleIn(text);
    const here = ctx.currentPage && /\b(this|the current|the open) (page|doc)\b|\bthis\b$/.test(t) ? ctx.currentPage : undefined;
    const title = named ?? here;
    if (/\b(find|search|look (for|up|through)|anything)\b.*\b(pages?|docs?|handbook|wiki|notes?|documentation|knowledge base)\b|\bwhat do(es)? (our|the) (docs?|pages?|handbook|wiki|notes) say\b|\b(in|on) (the|our) (handbook|wiki|docs|pages|knowledge base)\b|\bis there a (page|doc)\b/.test(t)) {
      const about = /\b(?:about|for|on|mentioning|say(?:s)? about|regarding)\s+["“]?([^"”?]+?)["”?]*$/i.exec(text)?.[1] ?? /["“]([^"”]+)["”]/.exec(text)?.[1];
      const words = (about ?? text.replace(/\b(find|search|look|for|up|through|the|our|pages?|docs?|handbook|wiki|notes?|documentation|knowledge base|in|on|a|any|anything|is there)\b/gi, "")).replace(/[?]/g, "").trim();
      if (words && !/^(the |our )?(handbook|wiki|docs|pages)$/i.test(words)) return { tool: "search_pages", args: { text: words } };
    }
    if (/\b(summar(y|ize|ise)|read|tl;?dr|recap|gist|outline|what does|what's in|what is in|what's on|explain)\b/.test(t) && /\b(page|doc|document|this)\b/.test(t) && title) return { tool: "read_page", args: { title } };
    if (/\b(spec|design doc|prd|requirements doc|one-pager)\b/.test(t) && /\b(write|draft|create|make|start)\b/.test(t)) {
      const key = keysIn(text, ctx, false)[0];
      if (key) return { tool: "draft", args: { kind: "spec", key } };
    }
    if (/\b(turn|convert|make|create|break)\b.*\b(issues|tasks|tickets|todos)\b.*\b(from|out of)\b|\b(turn|convert)\b.*\binto (issues|tasks|tickets)\b/.test(t) && (title || ctx.currentPage)) {
      const pageName = title ?? (/\b(?:from|out of|turn|convert)\s+(?:the\s+)?(?:page\s+)?["“]?(.+?)["”]?(?:\s+page)?(?:\s+into\b.*)?$/i.exec(text)?.[1] ?? ctx.currentPage);
      if (pageName) return { tool: "issues_from_page", args: { title: pageName } };
    }
    const renamePage = /\brename (?:the )?(?:page|doc)\s+["“]?(.+?)["”]?\s+(?:to|as)\s+["“]?(.+?)["”]?$/i.exec(text) ?? /\brename (?:the )?["“]?(.+?)["”]? (?:page|doc)\s+(?:to|as)\s+["“]?(.+?)["”]?$/i.exec(text) ?? (ctx.currentPage ? /\brename (this page|it)\s+(?:to|as)\s+["“]?(.+?)["”]?$/i.exec(text) : null);
    if (renamePage) return { tool: "update_page", args: { title: /^(this page|it)$/i.test(renamePage[1]!) ? ctx.currentPage : renamePage[1]!.trim(), rename: renamePage[2]!.trim() } };
    const append = /\b(?:add|append|write|put)\s+(?:a\s+)?(?:new\s+)?(section|note|paragraph|line|bit|part)?\s*(?:called\s+|about\s+|on\s+)?["“]?(.*?)["”]?\s+(?:to|on|in|at the end of)\s+(?:the\s+)?(?:page\s+)?["“]?(.+?)["”]?(?:\s+page)?\s*(?:[:\-]\s*(.+))?$/i.exec(text);
    if (append && /\b(page|doc|section|note)\b/i.test(text) && !/\b(sprint|release|backlog|issue|ticket|task|bug|story)\b/i.test(append[3]!)) {
      const [, kind, what, pageName, body] = append;
      let target = /^(this|this page|it)$/i.test(pageName!.trim()) && ctx.currentPage ? ctx.currentPage : pageName!.trim();
      let heading = what;
      // "add a section to How we work about code review": the page, then what the section is about.
      const tail = /^(.+?)\s+(?:about|on|for|called|titled)\s+(.+)$/i.exec(target);
      if (tail && kind && !heading) [target, heading] = [tail[1]!.trim(), tail[2]!.trim()];
      if (kind && /section|part/i.test(kind)) return { tool: "update_page", args: { title: target, heading: (heading || "New section").replace(/^./, (c) => c.toUpperCase()), append: body?.trim() || "_To write._" } };
      return { tool: "update_page", args: { title: target, append: (body ?? what ?? "").trim() || "_To write._" } };
    }
    const moveUnder = /\bmove\s+(?:the\s+)?(?:page\s+)?["“]?(.+?)["”]?(?:\s+page)?\s+(?:under|into|inside|below|beneath|to be a (?:child|subpage) of)\s+(?:the\s+)?["“]?(.+?)["”]?(?:\s+page)?$/i.exec(text);
    if (moveUnder && !statusIn(moveUnder[2]!, ctx.statuses) && !/\bsprint|backlog\b/i.test(moveUnder[2]!)) return { tool: "move_page", args: { title: moveUnder[1]!.trim(), under: moveUnder[2]!.trim() } };
    const moveTop = /\bmove\s+(?:the\s+)?(?:page\s+)?["“]?(.+?)["”]?(?:\s+page)?\s+to the top( level)?$/i.exec(text);
    if (moveTop && /\bpage\b/i.test(text)) return { tool: "move_page", args: { title: moveTop[1]!.trim(), under: "top" } };
    if (/\b(archive|unarchive)\b/.test(t) && /\b(page|doc)\b/.test(t) && title) return { tool: "archive_page", args: { title, archived: !/\bunarchive\b/.test(t) } };
    if (/\b(private|only me|just me|hide (it |this )?from (others|everyone|the team))\b/.test(t) && /\b(page|doc|make|set)\b/.test(t) && (title || ctx.currentPage)) return { tool: "page_privacy", args: { title: title ?? ctx.currentPage, private: true } };
    if (/\b(public|share (it|this|the page)? ?with (the )?(team|project|everyone)|unprivate|not private)\b/.test(t) && (title || ctx.currentPage) && /\b(page|doc|make|share|set)\b/.test(t)) return { tool: "page_privacy", args: { title: title ?? ctx.currentPage, private: false } };
    if (/\b(delete|remove|trash|get rid of)\b.*\b(page|doc|document|note)\b/.test(t)) {
      const target = title ?? /\b(?:called|titled|named)\s+["“]?(.+?)["”]?$/i.exec(text)?.[1] ?? /\b(?:page|doc|document|note)\s+(.+)$/i.exec(text)?.[1];
      if (target) return { tool: "delete_page", args: { title: target.trim() } };
    }
    if (/\b(meeting notes|minutes|standup notes|notes from)\b/.test(t) && /\b(create|write|start|new|add|take|make)\b/.test(t)) {
      const about = /\b(?:for|from|about|on)\s+(?!today\b)(.+)$/i.exec(text)?.[1];
      const today = new Date();
      const day = `${today.toLocaleString("en", { month: "short" })} ${today.getDate()}`;
      return { tool: "create_page", args: { title: `Meeting notes${about ? `: ${about.trim()}` : ""} (${day})`, body: "## Attendees\n\n- \n\n## Agenda\n\n- \n\n## Notes\n\n\n## Action items\n\n- [ ] \n" } };
    }
    if (/^(?:please\s+)?(?:can you\s+)?(create|write|start|new|add|draft|make)\b.*\b(page|doc|document|note|wiki|article|guide|runbook|checklist)\b/.test(t)) {
      const titleText = /\b(?:called|titled|named|about|for|on)\s+["“]?(.+?)["”]?$/i.exec(text)?.[1] ?? text.replace(/^.*\b(page|doc|document|note|wiki|article)\b\s*[:\-]?\s*/i, "");
      return { tool: "create_page", args: { title: titleText.trim().replace(/^our /i, "").replace(/^./, (c) => c.toUpperCase()) || "Untitled" } };
    }
  }

  // Drafts from real data (D9) and catching up (D10).
  if (/\b(write|draft|make|create|prepare|put together|generate)\b.*\bretro(spective)?\b|^retro(spective)?\b/.test(t)) {
    const sprint = /\bfor\s+["“]?([^"”]+?)["”]?$/i.exec(text)?.[1];
    return { tool: "draft", args: { kind: "retro", ...(sprint && !/\b(last|this|the) sprint\b/i.test(sprint) ? { sprint } : {}) } };
  }
  if (/\brelease notes?\b|\bchangelog\b/.test(t)) {
    const release = /\bfor\s+["“]?([^"”]+?)["”]?$/i.exec(text)?.[1];
    return { tool: "draft", args: { kind: "release_notes", ...(release && !/\b(next|this|the) release\b/i.test(release) ? { release } : {}) } };
  }
  if (/\b(write|draft|make|create|prepare|put together)\b.*\b(status update|weekly update|update for (the )?(team|stakeholders)|report for (the )?(team|stakeholders|my boss))\b/.test(t)) return { tool: "draft", args: { kind: "status_update" } };
  if (/\bcatch (me )?up\b|\bwhat (happened|changed|did i miss)\b|\bwhat'?s new\b|\bany(thing)? new\b|\bwhat'?s been (going on|happening)\b/.test(t)) {
    const daysBack = /\b(today|since yesterday|yesterday)\b/.test(t) ? 1 : /\b(\d{1,2})\s*days?\b/.exec(t)?.[1] ? Number(/\b(\d{1,2})\s*days?\b/.exec(t)![1]) : /\bmonth\b/.test(t) ? 30 : 7;
    const key = keys[0];
    return { tool: "catch_up", args: { ...(key ? { key } : {}), days: daysBack } };
  }

  // Reading and asking.
  if (!explicit.length && !creating) {
    if (/\b(what should i (do|work on)( next)?|what('s| is) next( for me)?|what do i do next|where should i start|what to (do|work on) next)\b/.test(t)) return { tool: "summarize", args: { scope: "next" } };
    if (!/^(open|go to|take me to|show( me)? the)\b/.test(t) && /\b(on my plate|my day|what('s| is) (due|on) (for me )?today|what (do|should) i (do|have) today|my (work|tasks|issues) (for )?today|today'?s (work|tasks))\b/.test(t)) return { tool: "summarize", args: { scope: "today" } };
    if (/\b(who('s| is) (working on|doing) what|what('s| is| are) (everyone|everybody|the team|people) (working on|doing|up to)|who has what|team workload|who('s| is) (busy|free|overloaded)|workload)\b/.test(t) && !/^(open|go to|show( me)? the)\b/.test(t)) return { tool: "summarize", args: { scope: "people" } };
    if (/\bvelocity\b|\bhow (much|many points) do we (usually )?(do|finish|get done)\b/.test(t)) return { tool: "summarize", args: { scope: "velocity" } };
    if (/\b(what('s| is) blocked|blocked (issues|tickets|work|items)|what('s| is) (stuck|waiting)|anything blocked|blockers)\b/.test(t)) {
      const query = queryFrom(text.replace(/\bblocked\b/gi, ""), ctx);
      return { tool: "search_issues", args: { blocked: true, ...(query ? { query } : {}) } };
    }
    if (/\b(summar(y|ize|ise)|status update|standup|stand-up|how('s| is| are)\b.*\b(going|doing)|progress report|what('s| is) left|are we on track|how are we doing)\b/.test(t) && !/\bpage\b/.test(t)) {
      if (keys.length === 1 && /\b(this|it)\b/.test(t)) return { tool: "issue_details", args: { key: keys[0] } };
      return { tool: "summarize", args: { scope: aboutMe(t) ? "mine" : /\b(project|everything|overall)\b/.test(t) ? "project" : "sprint" } };
    }
    if (/^how many\b/.test(t) || /\bcount (of )?(the )?(open )?(issues|bugs|tasks)\b/.test(t)) {
      const query = queryFrom(text, ctx);
      return { tool: "search_issues", args: query ? { query } : { query: "is:open" } };
    }
    const findText = /^(?:search|find|look)\s+(?:for\s+|up\s+)?["“]?(.+?)["”]?$/i.exec(text)?.[1];
    if (findText && !issueNouns.test(findText) && !queryFrom(findText, ctx)) return { tool: "search_issues", args: { text: findText.trim(), include_pages: true } };
    const aboutWork = issueNouns.test(t) || /\b(assigned|overdue|due|blocked|in progress|in review|backlog|working on|on my plate|finish(ed)?|done|left)\b/.test(t);
    const asking = /^(show|list|find|search|get|pull up|what|which|anything|any|are there|do i have|is there|whats|what's|who|give me)\b/.test(t) || /\b(assigned to me|my (issues|work|tasks|tickets|bugs)|overdue|due (today|this week|tomorrow|soon))\b/.test(t) || question;
    if (aboutWork && asking && !/\b(create|add|move|set|assign|delete|remove|archive|close|mark)\b/.test(t.replace(/^(what|which|who|show|list)\b.*/, (m) => m.replace(/\b(add|set)\b/g, "")))) {
      // "What am I working on?": my open work.
      if (/\b(what am i working on|what('s| is) assigned to me|what do i have|my (open )?(issues|work|tasks|tickets))\b/.test(t) && !/\b(done|finished|closed|bugs?|stor(y|ies)|epics?)\b/.test(t)) return { tool: "search_issues", args: { assignee: "me" } };
      const query = queryFrom(text, ctx);
      if (query) return { tool: "search_issues", args: { query } };
      const about = /\b(?:about|mention(?:ing)?|containing|with the word|for)\s+["“]?([^"”?]+?)["”?]*$/i.exec(text)?.[1];
      if (about && !/\b(me|my)\b/.test(about)) return { tool: "search_issues", args: { text: about } };
      return { tool: "search_issues", args: {} };
    }
  }

  // Getting around.
  if (/^(go to|open|show( me)?|take me to|navigate to|switch to|view|bring up|pull up|jump to)\b/.test(t) && !creating) {
    if (explicit.length) return { tool: "navigate", args: { issue: explicit[0] } };
    if (/\bsettings\b|\bpreferences\b/.test(t)) {
      for (const [pattern, section] of sectionWords) if (pattern.test(t.replace(/\b(settings|preferences)\b/g, ""))) return { tool: "navigate", args: { view: "settings", section } };
      return { tool: "navigate", args: { view: "settings" } };
    }
    for (const [pattern, view] of viewWords) if (pattern.test(t)) {
      // "open the Welcome page": that page, not the list of pages.
      if (view === "pages" || /\bpage\b/.test(t)) break;
      return { tool: "navigate", args: { view } };
    }
    const page = pageTitleIn(text) ?? /^(?:go to|open|show(?: me)?|take me to|view|jump to)\s+(?:the\s+)?["“]?(.+?)["”]?(?:\s+page)?$/i.exec(text)?.[1];
    if (page && !/^(pages|the pages|handbook|docs|wiki)$/i.test(page)) return { tool: "navigate", args: { page: page.trim() } };
    if (/\bpages\b|\bhandbook\b|\bdocs\b|\bwiki\b/.test(t)) return { tool: "navigate", args: { view: "pages" } };
  }
  if (/^(open|go to)\b.*\b(automations?|workflow|labels|recurring|custom fields)\b/.test(t)) {
    for (const [pattern, section] of sectionWords) if (pattern.test(t)) return { tool: "navigate", args: { view: "settings", section } };
  }

  // The project itself.
  const renameProject = /\b(?:rename (?:the |this |my )?project|call (?:the |this )?project|change (?:the )?project(?:'s)? name)\s+(?:to|as)?\s*["“]?(.+?)["”]?$/i.exec(text);
  if (renameProject && !explicit.length) return { tool: "rename_project", args: { name: renameProject[1]!.trim() } };
  if (!explicit.length && !creating && /^(?:please\s+)?(?:can you\s+)?(create|add|new|make)\b.*\b(label|tag)\b/.test(t)) {
    const name = /\b(?:label|tag)\s+(?:called\s+|named\s+)?["“#]?([\w-]+)["”]?/i.exec(text.replace(/\b(a|new)\s+(label|tag)\b/i, "$2"))?.[1];
    const colour = /\b(red|rose|pink|orange|amber|yellow|green|teal|blue|indigo|violet|purple|gr[ae]y|slate|brown)\b/i.exec(text)?.[1];
    if (name && !/^(called|named|to)$/i.test(name)) return { tool: "create_label", args: { name, ...(colour ? { color: colour.toLowerCase() } : {}) } };
  }
  if (!explicit.length && /\b(delete|remove)\b.*\b(the )?(label|tag)\b/.test(t)) {
    const name = /\b(?:label|tag)\s+["“#]?([\w-]+)["”]?/i.exec(text)?.[1];
    if (name) return { tool: "delete_label", args: { name } };
  }
  const wip = /\b(?:wip|work in progress) limit(?: of)? (\d+) (?:on|for|in) (?:the )?(.+?)(?: column)?$/i.exec(text) ?? /\blimit (?:the )?(.+?)(?: column)? to (\d+)\b/i.exec(text) ?? /\bmax(?:imum)? (?:of )?(\d+) (?:issues |cards )?in (?:the )?(.+?)(?: column)?$/i.exec(text);
  if (wip && !explicit.length) {
    const [a, b] = /^\d+$/.test(wip[1]!) ? [wip[2]!, wip[1]!] : [wip[1]!, wip[2]!];
    const status = statusIn(a, ctx.statuses);
    if (status) return { tool: "set_wip_limit", args: { status, limit: Number(b) } };
  }
  const noWip = /\b(?:remove|clear|no) (?:the )?(?:wip )?limit (?:on|for|from) (?:the )?(.+?)(?: column)?$/i.exec(text);
  if (noWip && statusIn(noWip[1]!, ctx.statuses)) return { tool: "set_wip_limit", args: { status: statusIn(noWip[1]!, ctx.statuses), limit: 0 } };
  const view = /\bsave\s+(.+?)\s+as\s+(?:a\s+)?(?:view|filter)?\s*(?:called|named)?\s*["“]?(.+?)["”]?$/i.exec(text);
  if (view && !explicit.length) {
    const query = queryFrom(view[1]!, ctx);
    if (query) return { tool: "save_view", args: { name: view[2]!.trim(), query } };
  }

  // Repeating issues: "every monday: weekly review", "create a daily standup task".
  const every = /\bevery (day|weekday|week|other week|two weeks|month|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b|\b(daily|weekly|fortnightly|biweekly|monthly)\b/i.exec(text);
  if (every && !explicit.length && (createVerbs.test(text) || /\b(recurring|repeat(ing)?|remind me)\b/i.test(text) || /^every\b/i.test(text))) {
    const word = (every[1] ?? every[2])!.toLowerCase();
    const map: Record<string, string> = { day: "day", daily: "day", weekday: "weekday", week: "week", weekly: "week", "other week": "2weeks", "two weeks": "2weeks", fortnightly: "2weeks", biweekly: "2weeks", month: "month", monthly: "month" };
    const first = days.includes(word) ? dateIn(word) : undefined;
    const summary =
      /[:\-–]\s*(.+)$/.exec(text)?.[1]?.trim() ??
      text
        .replace(/^\s*(please\s+)?(can you\s+)?(create|add|make|set up|new)\s+(a|an)?\s*(recurring|repeating)?\s*(daily|weekly|monthly|fortnightly|biweekly)?\s*(task|issue|bug|ticket|reminder)?\s*(called|to|for)?\s*/i, "")
        .replace(/^remind me to\s+/i, "")
        .replace(/\s*(every|each)\s+\w+(\s+\w+)?\s*$/i, "")
        .replace(/\b(daily|weekly|monthly|fortnightly|biweekly)\b/i, "")
        .trim();
    if (summary) return { tool: "create_recurring", args: { summary: summary.replace(/^./, (c) => c.toUpperCase()), every: map[word] ?? "week", ...(first ? { first } : {}), ...(/\bremind me\b|\bfor me\b/i.test(text) ? { assignee: "me" } : {}) } };
  }

  // Doing things to one issue.
  if (keys.length) {
    if (/\b(clone|copy|duplicate)\b/.test(t) && !/\b(duplicates|is a duplicate|duplicate of)\b/.test(t) && keys.length === 1) {
      const summary = /\b(?:as|called|named)\s+["“]?(.+?)["”]?$/i.exec(text)?.[1];
      return { tool: "clone_issue", args: { key: keys[0], ...(summary ? { summary } : {}) } };
    }
    const time = /\b(log(ged)?|spent|track(ed)?|record(ed)?|worked)\b/.test(t) ? durationIn(t.replace(KEY, "")) : undefined;
    if (time) {
      const note = /\b(?:for|on|doing)\s+(?!(?:[A-Za-z][A-Za-z0-9]{1,9}-\d+|this|it)\b)(.+)$/i.exec(text.replace(/\bon\s+[A-Za-z][A-Za-z0-9]{1,9}-\d+/i, ""))?.[1];
      return { tool: "log_work", args: { key: keys[0], time, ...(note ? { note: note.trim() } : {}) } };
    }
    if (/\b(unwatch|stop watching|unfollow|unsubscribe( from)?|mute)\b/.test(t)) return { tool: "watch_issue", args: { key: keys[0], on: false } };
    if (/\b(watch|follow|subscribe( to)?|keep me (posted|updated))\b/.test(t)) return { tool: "watch_issue", args: { key: keys[0], on: true } };
    if (/\b(unvote|take back my vote|remove my vote)\b/.test(t)) return { tool: "vote_issue", args: { key: keys[0], on: false } };
    if (/\b(vote|upvote|\+1)\b/.test(t)) return { tool: "vote_issue", args: { key: keys[0], on: true } };
    if (/\b(top|bottom) of (the )?(backlog|sprint|list|queue|column)\b|\b(to the )?(top|bottom)\b$|\b(above|before) [a-z][a-z0-9]{1,9}-\d+/.test(t) || (/^prioriti[sz]e\b/.test(t) && !/\b(higher|lower)\b/.test(t))) {
      const before = /\b(?:above|before)\s+([A-Za-z][A-Za-z0-9]{1,9}-\d+)/i.exec(text)?.[1]?.toUpperCase();
      return { tool: "rank_issue", args: { key: keys[0], ...(before ? { before } : { position: /\bbottom\b/.test(t) ? "bottom" : "top" }) } };
    }
    if (/\b(accept|decline|reject|snooze)\b/.test(t)) {
      const decision = /\baccept\b/.test(t) ? "accept" : /\bsnooze\b/.test(t) ? "snooze" : "decline";
      return { tool: "triage_issues", args: { keys, decision, ...(decision === "snooze" && dateIn(text) ? { until: dateIn(text) } : {}) } };
    }
  }
  if (!explicit.length && /\b(accept|decline|reject|snooze)\b.*\b(triage|everything|all|them)\b/.test(t)) {
    return { tool: "triage_issues", args: { all: true, decision: /\baccept\b/.test(t) ? "accept" : /\bsnooze\b/.test(t) ? "snooze" : "decline" } };
  }

  // Archive and delete, only for the issue itself.
  if (keys.length && !/\b(page|doc)\b/.test(t)) {
    if (/\b(archive|remove .* from the board|hide)\b/.test(t)) return { tool: "archive_issues", args: { keys } };
    if (/\b(delete|remove|get rid of|trash|bin|kill|drop)\b/.test(t)) {
      // "Delete the label from HER-5" and the like were handled above; anything else naming part of an issue isn't a delete.
      if (partWords.test(text.replace(KEY, "").replace(/\b(delete|remove|get rid of|trash|bin|kill|drop|it|this|please|issue|ticket|bug|task|story|them|those|these|both|and)\b/gi, ""))) return null;
      return { tool: "delete_issues", args: { keys } };
    }
  }

  // Creating issues.
  if (creating || creatingUnder || /^remind me to\b/i.test(text) || /^(there'?s|there is) a bug\b/i.test(text)) {
    const parentKey = creatingUnder ? explicit[0] : undefined;
    const body = parentKey ? text.replace(new RegExp(`\\s*(?:to|for|in|under|of)?\\s*(?:the\\s+)?(?:epic\\s+|story\\s+|issue\\s+)?${parentKey}\\b`, "i"), "") : text;
    // Several at once: "create 3 tasks: design, build and test", "add subtasks to HER-1: a, b, c".
    const many = /^(?:.*?)\b(?:(\d+|two|three|four|five|six|seven|eight|nine|ten|some|a few|several)\s+)?(?:new\s+)?(issues|tickets|tasks|bugs|stories|subtasks|sub-tasks|todos|items)\b[^:]*:\s*(.+)$/i.exec(body) ?? /^(?:create|add|make)\s+(?:new\s+)?(issues|tickets|tasks|bugs|stories|subtasks|todos)\s+(?:for|called)\s+(.+)$/i.exec(body);
    if (many) {
      const listText = many.length === 4 ? many[3]! : many[2]!;
      const noun = many.length === 4 ? many[2]! : many[1]!;
      const items = listText.split(/\s*(?:,|;|\band\b|\n|\s-\s)\s*/i).map((item) => item.trim().replace(/^["“']|["”'.]$/g, "")).filter((item) => item.length > 1);
      if (items.length > 1) {
        const type = parentKey ? "subtask" : typeIn(noun) ?? "task";
        return items.slice(0, 25).map((item) => ({ tool: "create_issue" as const, args: { summary: item.replace(/^./, (c) => c.toUpperCase()), type, ...(parentKey ? { parent: parentKey } : {}) } }));
      }
    }
    const remind = /^remind me to\s+(.+)$/i.exec(text);
    const summary = remind ? summaryFrom(`create ${remind[1]}`.replace(/\s+(today|tomorrow|tonight|on \w+|by \w+|next \w+|this \w+|monday|tuesday|wednesday|thursday|friday|saturday|sunday|in \d+ days?)$/i, "")) : summaryFrom(body.replace(/^(there'?s|there is) a bug\s*(where|that|with|in)?\s*/i, "create a bug: "));
    if (!summary) return null;
    const args: Record<string, unknown> = { summary };
    const type = /^(there'?s|there is) a bug\b/i.test(text) ? "bug" : typeIn(body.slice(0, 40).replace(/^(i|we) need (a|an|another)\s+/i, ""));
    if (type) args.type = parentKey && type !== "bug" ? "subtask" : type;
    else if (parentKey) args.type = "subtask";
    if (parentKey) args.parent = parentKey;
    const priority = /\bpriority\b|\burgent\b|\bcritical\b|\basap\b/i.test(text) ? priorityIn(text) : undefined;
    if (priority) args.priority = priority;
    const person = remind ? "me" : personIn(text);
    if (person && person !== "nobody") args.assignee = person;
    const due = remind || /\b(due|by|before|deadline)\b/i.test(text) ? dateIn(text) : undefined;
    if (due) args.due = due;
    const points = pointsIn(text);
    if (points !== undefined) args.points = points;
    const labels = labelsIn(text);
    if (labels) args.labels = labels;
    const sprint = sprintIn(text);
    if (sprint) args.sprint = sprint;
    return { tool: "create_issue", args };
  }

  // Changing issues named by key (or "it").
  if (keys.length) {
    const args: Record<string, unknown> = { keys };
    const rest = t.replace(KEY, " ").replace(/\s+/g, " ");
    // Dates first: "AB-5 starts monday" is a start date, not "start working".
    const startDate = /\b(start(s|ing)? (date|on|from)|starts\b|begins?|kick(s)? off on)\b/.test(rest) ? dateIn(text) : undefined;
    if (startDate && !/\bdue\b/.test(rest)) args.start = startDate;
    const shift = (/\b(delay|postpone|slip|push back)\b/.test(rest) || (/\b(push|move|extend|bring|pull)\b/.test(rest) && /\b(deadline|due( date)?|it|back|forward|out|in)\b/.test(rest))) ? shiftIn(rest) : undefined;
    if (shift !== undefined) args.due_shift_days = shift;
    // Description.
    const description = /\b(?:description|desc|details)\b(?:\s+(?:of|on|for)\s+(?:it|this|[A-Za-z][A-Za-z0-9]{1,9}-\d+))?\s*(?:to\s*:?|as|:|=)\s*["“]?([\s\S]+?)["”]?$/i.exec(text);
    if (description && /\b(set|change|update|replace|make|write|description is)\b/i.test(text)) args.description = description[1]!.trim();
    const appendDescription = /\badd\s+(?:to\s+)?(?:the\s+)?(?:description|notes?)\s+(?:of\s+)?(?:[A-Za-z][A-Za-z0-9]{1,9}-\d+|it|this)?\s*[:\-]?\s*(.+)$/i.exec(text) ?? /\badd\s+["“](.+?)["”]\s+to\s+(?:the\s+)?description\b/i.exec(text);
    if (appendDescription && !args.description) args.append_description = appendDescription[1]!.trim();
    // Parent: "make AB-7 a child of AB-1", "move AB-7 under AB-1", "AB-7 is part of AB-1".
    if (explicit.length === 2 && /\b(child of|subtask of|sub-task of|under|part of|belongs to|inside|in epic|parent (is|to|of)|into epic)\b/.test(rest)) {
      return { tool: "update_issues", args: { keys: [explicit[0]], parent: explicit[1], ...(/\bsub-?task\b/.test(rest) ? { type: "subtask" } : {}) } };
    }
    const done = /\b(move|mark|set|put|change|close|finish|complete|start|reopen|send|is|as|to|resolve|fixed|done)\b/.test(rest) || /\b(done|finished|in review|in progress|fixed)\b/.test(rest);
    const sprint = sprintIn(text);
    if (sprint) args.sprint = sprint;
    else if (done && !/\bassign/.test(rest) && !startDate && shift === undefined && !args.description && !args.append_description) {
      // "I finished AB-3", "AB-5 is done", "start working on AB-5".
      const status = statusIn(rest.replace(/\b(start(s|ing)? (date|on)|starts \w+day)\b/g, ""), ctx.statuses);
      if (status && !/\bpriority\b/.test(rest)) args.status = status;
    }
    if (/\bassign|\bgive\b|\bunassign|\bhand (it )?(over )?to\b|\bowner\b|\bi'?ll take\b|\bi'?ll (do|handle|own)\b|\bi'?m on\b|\bi'?ve got\b|\blet me take\b|\btake (it|this|over)\b/.test(rest) || /@[a-z]/i.test(text)) {
      const person = personIn(text) ?? /\bto\s+([A-Za-z][a-z]+)\b/.exec(text.replace(KEY, ""))?.[1];
      if (person && !/^(the|a|do|in|done|review|progress|backlog|next|current)$/i.test(person)) args.assignee = person;
    }
    const labels = labelsIn(text);
    if (labels) args.add_labels = labels;
    if (/\b(lower|reduce|decrease|drop|downgrade|deprioriti[sz]e)\b.*\bpriority\b|\bpriority\b.*\b(down|lower)\b|\bless (urgent|important)\b|\bdeprioriti[sz]e\b/.test(rest)) args.priority = "lower";
    else if (/\b(raise|increase|bump|escalate|up|higher)\b.*\bpriority\b|\bpriority\b.*\b(up|higher)\b|\bmore (urgent|important)\b|\bprioriti[sz]e\b.*\bhigher\b|\bescalate\b/.test(rest)) args.priority = "higher";
    else if (/\bpriority\b|\burgent\b|\bcritical\b|\basap\b|\b(make|set|mark)\b.*\b(highest|high|medium|low|lowest)\b|\bis (high|low|urgent|critical)\b/.test(rest)) {
      // "tag it with urgent": urgent is the label, not the priority.
      const priority = priorityIn(labels ? rest.replace(new RegExp(`\\b(${labels.map(escape).join("|")})\\b`, "gi"), "") : rest);
      if (priority) args.priority = priority;
    }
    const points = pointsIn(text);
    if (points !== undefined && /\b(points?|pts|estimate|sp)\b/i.test(text)) args.points = points;
    if (/\bdue\b|\bdeadline\b/.test(rest) && shift === undefined) {
      const due = /\b(no|clear|remove)\b.*\bdue\b/.test(rest) ? "" : dateIn(text);
      if (due !== undefined) args.due = due;
    }
    if (/\b(rename|retitle|call it|change the (title|summary|name))\b/.test(rest)) {
      const summary = /\b(?:to|as)\s+["“]?(.+?)["”]?$/i.exec(text)?.[1];
      if (summary) args.summary = summary;
    }
    if (/\b(make|change|convert|turn)\b.*\b(into|to)\b/.test(rest) && !args.status) {
      const type = typeIn(rest.replace(/\b(the )?(current|next) sprint\b/g, ""));
      if (type) args.type = type;
    }
    if (Object.keys(args).length > 1) return { tool: "update_issues", args };
    if (/^(open|show|view|go to)\b/.test(t) && explicit.length) return { tool: "navigate", args: { issue: explicit[0] } };
  }
  return null;
}

/** Tool calls for each part of a request, and the parts that weren't understood. */
export function interpretParts(text: string, ctx: EngineContext): { calls: ToolCall[]; missed: string[]; correction: boolean } {
  const cleaned = fixTypos(text.trim().replace(/^(hey |hi |ok |okay )?(hermione)?[,:]?\s*/i, "").replace(/\s+(please|pls|thanks|thank you|thx)[.!]*$/i, "").replace(/^(please|pls|kindly)\s+/i, ""));
  const follow = followUp(cleaned, ctx);
  if (follow) return { calls: follow.calls, missed: [], correction: follow.correction };
  // Not a correction after all: "actually, what's blocked?" is just "what's blocked?".
  const fresh = cleaned.replace(/^(no|nope|oops|whoops|sorry|actually|wait|my bad)\s*[,!.]+\s*/i, "") || cleaned;
  const calls: ToolCall[] = [];
  const missed: string[] = [];
  for (const part of clauses(fresh)) {
    const created = calls.some((call) => call.tool === "create_issue");
    const result = one(part.replace(/^(and|also|then|please|can you|could you)\s+/i, ""), ctx, created);
    if (!result) {
      missed.push(part);
      continue;
    }
    for (const call of Array.isArray(result) ? result : [result]) {
      const last = calls[calls.length - 1];
      // "move it to review and make it urgent" is one update to one issue.
      if (last?.tool === "update_issues" && call.tool === "update_issues" && Array.isArray(last.args.keys) && JSON.stringify(last.args.keys) === JSON.stringify(call.args.keys)) {
        last.args = { ...last.args, ...call.args };
        continue;
      }
      // "create a bug … and assign it to me": the new issue gets the fields.
      if (call.tool === "update_issues" && Array.isArray(call.args.keys) && call.args.keys[0] === NEW_ISSUE) {
        const made = [...calls].reverse().find((item) => item.tool === "create_issue");
        if (made) {
          const { keys: _keys, add_labels, ...fields } = call.args;
          made.args = { ...made.args, ...fields, ...(Array.isArray(add_labels) ? { labels: [...((made.args.labels as string[]) ?? []), ...(add_labels as string[])] } : {}) };
          continue;
        }
      }
      // The same thing said twice ("clear everything? delete all…") is done once.
      if (calls.some((item) => item.tool === call.tool && JSON.stringify(item.args) === JSON.stringify(call.args))) continue;
      calls.push(call);
    }
  }
  return { calls, missed, correction: false };
}

/** Tool calls for a request, or null when any part of it wasn't understood. */
export function interpret(text: string, ctx: EngineContext): ToolCall[] | null {
  const { calls, missed } = interpretParts(text, ctx);
  return calls.length && !missed.length ? calls : null;
}

/**
 * A model's dates checked against the words: when the request names a day
 * ("friday", "tomorrow", "next week", "dec 4"), the date parser here decides,
 * not the model, which can count weekdays wrong. Only for a request naming one
 * date, and only the due date of an issue it creates or changes.
 */
export function pinDates(calls: ToolCall[], text: string, today = new Date()): ToolCall[] {
  const said = dateIn(text, today);
  if (!said || /\b\d{4}-\d{2}-\d{2}\b/.test(text)) return calls;
  const dated = calls.filter((call) => (call.tool === "create_issue" || call.tool === "update_issues") && typeof call.args.due === "string" && call.args.due);
  if (dated.length !== 1) return calls;
  return calls.map((call) => (call === dated[0] ? { ...call, args: { ...call.args, due: said } } : call));
}

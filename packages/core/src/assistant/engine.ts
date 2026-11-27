import type { ToolCall } from "./tools";

/**
 * The built-in command engine: turns plain sentences into tool calls with
 * patterns, no model needed. It answers the common requests instantly and
 * offline; anything it can't place goes to the local model when one is set up.
 */

export type EngineContext = {
  /** The issue open on screen, for "this" and "it". */
  currentKey: string | null;
  statuses: string[];
};

const KEY = /\b([A-Za-z][A-Za-z0-9]{1,9}-\d+)\b/g;

function keysIn(text: string, ctx: EngineContext): string[] {
  const keys = [...text.matchAll(KEY)].map((match) => match[1]!.toUpperCase());
  if (keys.length === 0 && ctx.currentKey && /\b(this|it|this issue|this one|current issue)\b/i.test(text)) return [ctx.currentKey];
  return [...new Set(keys)];
}

const priorityWords: [RegExp, string][] = [
  [/\b(highest|urgent|critical|blocker|p0)\b/i, "highest"],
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

/** Map loose words to a workflow status name. */
function statusIn(text: string, statuses: string[]): string | undefined {
  const t = text.toLowerCase();
  const escape = (value: string) => value.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const exact = [...statuses].sort((a, b) => b.length - a.length).find((name) => new RegExp(`\\b${escape(name)}\\b`).test(t));
  if (exact) return exact;
  const find = (pattern: RegExp) => statuses.find((name) => pattern.test(name));
  if (/\b(done|complete[d]?|finished|closed|close|resolved|shipped)\b/.test(t)) return find(/done|complete|closed/i);
  if (/\b(review|reviewing|qa)\b/.test(t)) return find(/review|qa/i);
  if (/\b(in progress|doing|started|start|working on|wip)\b/.test(t)) return find(/progress|doing/i);
  if (/\b(to ?do|reopen(ed)?|not started|open)\b/.test(t)) return find(/to ?do|open|backlog/i);
  if (/\bblocked\b/.test(t)) return find(/blocked/i);
  return undefined;
}

const days = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** Due dates people write: today, tomorrow, friday, next week, in 3 days, nov 30, 2026-12-01. */
export function dateIn(text: string, today = new Date()): string | undefined {
  const t = text.toLowerCase();
  const iso = /\b(\d{4}-\d{2}-\d{2})\b/.exec(t);
  if (iso) return iso[1];
  const base = new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()));
  const add = (n: number) => new Date(base.getTime() + n * 86400000).toISOString().slice(0, 10);
  if (/\btoday\b|\beod\b|end of (the )?day/.test(t)) return add(0);
  if (/\btomorrow\b/.test(t)) return add(1);
  if (/\bnext week\b/.test(t)) return add(7);
  if (/\bend of (the )?week\b/.test(t)) return add((5 - base.getUTCDay() + 7) % 7);
  const inDays = /\bin (\d{1,2}) days?\b/.exec(t);
  if (inDays) return add(Number(inDays[1]));
  const inWeeks = /\bin (\d) weeks?\b/.exec(t);
  if (inWeeks) return add(Number(inWeeks[1]) * 7);
  const day = days.findIndex((name) => new RegExp(`\\b(by |on |due |next )?${name}\\b`).test(t));
  if (day >= 0) return add(((day - base.getUTCDay() + 7) % 7) || 7);
  const md = new RegExp(`\\b(${months.join("|")})[a-z]*\\.? (\\d{1,2})\\b`).exec(t);
  if (md) {
    const month = months.indexOf(md[1]!);
    let year = base.getUTCFullYear();
    if (Date.UTC(year, month, Number(md[2])) < base.getTime()) year += 1;
    return new Date(Date.UTC(year, month, Number(md[2]))).toISOString().slice(0, 10);
  }
  return undefined;
}

function personIn(text: string): string | undefined {
  if (/\b(to|for) (me|myself)\b|\bassign(ed)? (it )?to me\b|\bmine\b/i.test(text)) return "me";
  if (/\bunassign|\bto nobody\b|\bno one\b/i.test(text)) return "nobody";
  const at = /@([a-z0-9_-]{2,32})/i.exec(text);
  if (at) return at[1]!.toLowerCase();
  const named = /\b(?:assign(?:ed)?(?: it)? to|give (?:it )?to|for|owner is|owned by)\s+([A-Z][a-z]+(?: [A-Z][a-z]+)?)/.exec(text);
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
  [/\bboard\b|\bkanban\b/i, "board"],
  [/\bbacklog\b/i, "backlog"],
  [/\bissues?\b|\btickets?\b|\blist\b/i, "issues"],
  [/\bsprints?\b/i, "sprints"],
  [/\broadmap\b|\btimeline\b/i, "roadmap"],
  [/\breleases?\b/i, "releases"],
  [/\bpages?\b|\bhandbook\b|\bdocs?\b|\bwiki\b/i, "pages"],
  [/\binbox\b|\bnotifications?\b/i, "inbox"],
  [/\bsettings\b|\bpreferences\b/i, "settings"],
  [/\bhome\b|\bdashboard\b/i, "home"],
];

/** Pull an issue summary out of "create a bug: login fails on Safari, high priority, for @priya". */
function summaryFrom(text: string): string {
  let rest = text
    .replace(/^\s*(please\s+)?(can you\s+)?(create|add|new|log|file|make|open|raise|write up)\s+(me\s+)?(an?\s+|another\s+|the\s+)?(new\s+)?(bug|task|story|epic|sub-?task|issue|ticket|todo|to-do|item|card)?\s*(called|named|titled|saying|that says|for|about|to)?\s*[:\-–]?\s*/i, "")
    .trim();
  // Trailing modifiers become fields, not words in the title.
  const cut = /[,;]?\s*(\b(assign(ed)? to|for @|for me\b|due\b|by (today|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday|next)|(highest|high|medium|low|lowest|urgent|critical) priority|priority (highest|high|medium|low|lowest)|\d+\s*(points?|pts)\b|in (the )?(current|next) sprint|in (the )?backlog|labell?ed|tag(ged)? (with|as))|@[a-z])/i.exec(rest);
  if (cut && cut.index > 3) rest = rest.slice(0, cut.index);
  return rest.replace(/^["“']|["”'.]$/g, "").trim().replace(/^./, (c) => c.toUpperCase());
}

function labelsIn(text: string): string[] | undefined {
  const match = /\b(?:label(?:l?ed)?|tag(?:ged)?)\s+(?:it\s+)?(?:with\s+|as\s+)?([#\w-]+(?:\s*(?:,|and)\s*[#\w-]+)*)/i.exec(text);
  return match ? match[1]!.split(/\s*(?:,|and)\s*/).map((label) => label.replace(/^#/, "")).filter(Boolean) : undefined;
}

function sprintIn(text: string): string | undefined {
  if (/\b(current|this|active) sprint\b/i.test(text)) return "current";
  if (/\bnext sprint\b/i.test(text)) return "next";
  if (/\b(to|in|into|back to) (the )?backlog\b|\bout of (the )?sprint\b/i.test(text)) return "backlog";
  return undefined;
}

function pointsIn(text: string): number | undefined {
  const match = /\b(\d{1,3})\s*(points?|pts|sp)\b/i.exec(text) ?? /\b(?:estimate|points?)\s*(?:at|to|=|:)?\s*(\d{1,3})\b/i.exec(text);
  return match ? Number(match[1]) : undefined;
}

/** Split "move HER-1 to done and assign HER-2 to @jules" into separate requests. */
function clauses(text: string): string[] {
  return text
    .split(/\n+|;\s*|\.\s+(?=[A-Z])|\s+(?:and then|then|also)\s+|\s+and\s+(?=(?:move|mark|assign|set|create|add|make|switch|change|open|go|start|complete|archive|plan|comment|label|close)\b)/i)
    .map((part) => part.trim())
    .filter(Boolean);
}

function one(text: string, ctx: EngineContext): ToolCall | ToolCall[] | null {
  const t = text.toLowerCase();
  const keys = keysIn(text, ctx);

  // Look and feel.
  if (/\b(dark|night)\s*(mode|theme)?\b/.test(t) && /\b(dark|night)\b/.test(t) && !keys.length) return { tool: "set_theme", args: { theme: "dark" } };
  if (/\blight\s*(mode|theme)\b|switch to light|\bday mode\b/.test(t)) return { tool: "set_theme", args: { theme: "light" } };
  if (/\b(match|follow|same as) (my |the )?(mac|system|os|computer)\b|\bauto(matic)? theme\b/.test(t)) return { tool: "set_theme", args: { theme: "system" } };
  if (/\b(font|text|letters|type|everything)\b.*\b(bigger|larger|increase|zoom in|up)\b|\b(bigger|larger|increase|zoom in)\b.*\b(font|text|letters|type)\b/.test(t))
    return { tool: "set_text_size", args: { size: /\b(much|a lot|way|huge|very)\b/.test(t) ? "larger" : "large" } };
  if (/\b(font|text|letters|type)\b.*\b(smaller|decrease|zoom out|down)\b|\b(smaller|decrease|zoom out)\b.*\b(font|text|letters|type)\b/.test(t)) return { tool: "set_text_size", args: { size: "small" } };
  if (/\b(reset|normal|default)\b.*\b(font|text) size\b|\b(font|text) size\b.*\b(reset|normal|default)\b/.test(t)) return { tool: "set_text_size", args: { size: "normal" } };
  if (/\b(compact|denser|tighter|condensed|fit more)\b/.test(t)) return { tool: "set_density", args: { density: "compact" } };
  if (/\b(comfortable|spacious|roomier|more space|less cramped)\b/.test(t)) return { tool: "set_density", args: { density: "comfortable" } };
  if (/\b(accent|colou?r|theme colou?r|make it|change it to)\b/.test(t) && !keys.length) {
    for (const [pattern, accent] of accentWords) if (pattern.test(t)) return { tool: "set_accent", args: { accent } };
  }
  if (/\b(collapse|hide|close|expand|show|open|toggle)\b.*\bsidebar\b/.test(t)) return { tool: "toggle_sidebar", args: {} };

  // Sprints.
  if (/\b(create|add|new|make|set up)\b.*\bsprint\b/.test(t) && !/\bplan\b.*\bwith\b/.test(t)) {
    const name = /\b(?:called|named)\s+["“]?([^"”,]+)["”]?/i.exec(text)?.[1]?.trim();
    const weeks = /\b(\d)\s*(?:-\s*)?weeks?\b/.exec(t)?.[1];
    const goal = /\bgoal(?: is| of)?[:\s]+(.+)$/i.exec(text)?.[1]?.trim();
    return { tool: "create_sprint", args: { ...(name ? { name } : {}), ...(weeks ? { weeks: Number(weeks) } : {}), ...(goal ? { goal } : {}) } };
  }
  if (/\b(plan|fill|load)\b.*\bsprint\b/.test(t)) {
    const budget = /\b(\d{1,3})\s*(points?|pts)\b/.exec(t)?.[1];
    return { tool: "plan_sprint", args: { sprint: /\b(current|this|active)\b/.test(t) ? "current" : "next", ...(keys.length ? { keys } : { points: budget ? Number(budget) : 20 }) } };
  }
  if (/\b(start|begin|kick off|launch)\b.*\bsprint\b/.test(t)) return { tool: "start_sprint", args: { sprint: "next" } };
  if (/\b(complete|finish|close|end|wrap up)\b.*\bsprint\b/.test(t)) return { tool: "complete_sprint", args: { unfinished: /\bnext\b/.test(t) ? "next" : "backlog" } };

  // Drafts from real data (D9) and catching up (D10).
  if (/\b(write|draft|make|create|prepare|put together|generate)\b.*\bretro(spective)?\b|^retro(spective)?\b/.test(t)) {
    const sprint = /\bfor\s+["“]?([^"”]+?)["”]?$/i.exec(text)?.[1];
    return { tool: "draft", args: { kind: "retro", ...(sprint && !/\b(last|this|the) sprint\b/i.test(sprint) ? { sprint } : {}) } };
  }
  if (/\brelease notes?\b|\bchangelog\b/.test(t)) {
    const release = /\bfor\s+["“]?([^"”]+?)["”]?$/i.exec(text)?.[1];
    return { tool: "draft", args: { kind: "release_notes", ...(release && !/\b(next|this|the) release\b/i.test(release) ? { release } : {}) } };
  }
  if (/\b(write|draft|make|create|prepare|put together)\b.*\b(status update|weekly update|update for (the )?(team|stakeholders))\b/.test(t)) return { tool: "draft", args: { kind: "status_update" } };
  if (/\bcatch (me )?up\b|\bwhat (happened|changed|did i miss)\b|\bwhat'?s new\b|\bany(thing)? new\b/.test(t)) {
    const days = /\b(today|since yesterday|yesterday)\b/.test(t) ? 1 : /\b(\d{1,2})\s*days?\b/.exec(t)?.[1] ? Number(/\b(\d{1,2})\s*days?\b/.exec(t)![1]) : /\bmonth\b/.test(t) ? 30 : 7;
    const key = keys[0] ?? (/\b(this|it)\b/.test(t) && ctx.currentKey ? ctx.currentKey : undefined);
    return { tool: "catch_up", args: { ...(key ? { key } : {}), days } };
  }

  // Reading.
  if (/\b(summar(y|ize|ise)|status update|standup|stand-up|how('s| is| are)\b.*\b(going|doing)|progress report|what('s| is) left)\b/.test(t)) {
    return { tool: "summarize", args: { scope: /\b(my|mine|i)\b|\bfor me\b|\bi'm\b/.test(t) ? "mine" : /\b(project|everything|overall)\b/.test(t) ? "project" : "sprint" } };
  }
  const aboutWork = /\b(issues?|tasks?|bugs?|tickets?|stor(y|ies)|epics?|work|items?|todos?|assigned|overdue|due|cards?|blocked|in progress|in review)\b/.test(t);
  if (!keys.length && aboutWork && (/^(show|list|find|search|what|which|anything|any|are there|do i have|how many)\b/.test(t) || /\b(assigned to me|my (issues|work|tasks|tickets)|overdue|due (today|this week))\b/.test(t)) && !/\b(create|add|move|set|assign)\b/.test(t)) {
    const args: Record<string, unknown> = {};
    if (/\b(me|my|mine)\b/.test(t)) args.assignee = "me";
    if (/\boverdue|late\b/.test(t)) args.overdue = true;
    const priority = priorityIn(t);
    if (priority) args.priority = priority;
    const type = typeIn(t);
    if (type && !/\bissues?\b/.test(t.replace(/\b(bugs?|tasks?|stor(y|ies)|epics?)\b/, ""))) args.type = type;
    else if (type) args.type = type;
    const status = statusIn(t, ctx.statuses);
    if (status) args.status = status;
    const about = /\b(?:about|mention(?:ing)?|containing|with the word|for)\s+["“]?([^"”]+?)["”]?$/i.exec(text)?.[1];
    if (about && !/\b(me|my)\b/.test(about)) args.text = about;
    return { tool: "search_issues", args };
  }

  // Navigation.
  if (/^(go to|open|show( me)?|take me to|navigate to|switch to|view)\b/.test(t)) {
    if (keys.length) return { tool: "navigate", args: { issue: keys[0] } };
    for (const [pattern, view] of viewWords) if (pattern.test(t)) return { tool: "navigate", args: { view } };
  }

  // Pages.
  if (/\b(create|write|start|new|add|draft)\b.*\b(page|doc|document|note|wiki)\b/.test(t)) {
    const title = /\b(?:called|titled|named|about|for|on)\s+["“]?(.+?)["”]?$/i.exec(text)?.[1] ?? text.replace(/^.*\b(page|doc|document|note)\b\s*[:\-]?\s*/i, "");
    return { tool: "create_page", args: { title: title.trim().replace(/^./, (c) => c.toUpperCase()) || "Untitled" } };
  }

  // Comments.
  const commentMatch = /\b(?:comment|reply|note)\s+(?:on\s+)?(?:[A-Za-z][A-Za-z0-9]{1,9}-\d+|this|it)\s*[:\-,]?\s*(?:saying|that)?\s*(.+)$/i.exec(text);
  if (commentMatch && keys.length) return { tool: "comment", args: { key: keys[0], text: commentMatch[1]!.trim().replace(/^["“]|["”]$/g, "") } };

  // Archive.
  if (keys.length && /\b(archive|delete|remove|get rid of|trash)\b/.test(t)) return { tool: "archive_issues", args: { keys } };

  // Creating.
  if (!keys.length && /^\s*(please\s+)?(can you\s+)?(create|add|new|log|file|make|open|raise)\b/i.test(text)) {
    const summary = summaryFrom(text);
    if (!summary) return null;
    const args: Record<string, unknown> = { summary };
    const type = typeIn(text.slice(0, 40));
    if (type) args.type = type;
    const priority = /\bpriority\b|\burgent\b|\bcritical\b/i.test(text) ? priorityIn(text) : undefined;
    if (priority) args.priority = priority;
    const person = personIn(text);
    if (person && person !== "nobody") args.assignee = person;
    const due = /\b(due|by)\b/i.test(text) ? dateIn(text) : undefined;
    if (due) args.due = due;
    const points = pointsIn(text);
    if (points !== undefined) args.points = points;
    const labels = labelsIn(text);
    if (labels) args.labels = labels;
    const sprint = sprintIn(text);
    if (sprint) args.sprint = sprint;
    return { tool: "create_issue", args };
  }

  // Updating issues named by key.
  if (keys.length) {
    const args: Record<string, unknown> = { keys };
    const status = /\b(move|mark|set|put|change|close|finish|complete|start|reopen|send|is|as|to)\b/.test(t) || /\b(done|finished|in review|in progress)\b/.test(t) ? statusIn(t.replace(KEY, ""), ctx.statuses) : undefined;
    const sprint = sprintIn(text);
    if (sprint) args.sprint = sprint;
    else if (status && !/\bassign/.test(t)) args.status = status;
    if (/\bassign|\bgive\b|\bunassign|\bhand (it )?(over )?to\b|\bowner\b/.test(t) || /@[a-z]/i.test(text)) {
      const person = personIn(text) ?? /\bto\s+([A-Za-z][a-z]+)\b/.exec(text)?.[1];
      if (person) args.assignee = person;
    }
    if (/\bpriority\b|\burgent\b|\bcritical\b|\b(make|set)\b.*\b(highest|high|medium|low|lowest)\b/.test(t)) {
      const priority = priorityIn(t.replace(KEY, ""));
      if (priority) args.priority = priority;
    }
    const points = pointsIn(text);
    if (points !== undefined && /\b(points?|pts|estimate|sp)\b/i.test(text)) args.points = points;
    if (/\bdue\b|\bdeadline\b/.test(t)) {
      const due = /\b(no|clear|remove)\b.*\bdue\b/.test(t) ? "" : dateIn(text);
      if (due !== undefined) args.due = due;
    }
    const labels = labelsIn(text);
    if (labels) args[/\b(untag|remove (the )?label)/i.test(text) ? "remove_labels" : "add_labels"] = labels;
    if (/\b(rename|retitle|call it)\b/.test(t)) {
      const summary = /\b(?:to|as)\s+["“]?(.+?)["”]?$/i.exec(text)?.[1];
      if (summary) args.summary = summary;
    }
    if (/\b(make|change|convert)\b.*\b(into|to)\b/.test(t)) {
      const type = typeIn(t.replace(KEY, ""));
      if (type) args.type = type;
    }
    if (Object.keys(args).length > 1) return { tool: "update_issues", args };
    if (/^(open|show|view|go to)\b/.test(t)) return { tool: "navigate", args: { issue: keys[0] } };
  }
  return null;
}

/** Tool calls for a request, or null when nothing was understood. */
export function interpret(text: string, ctx: EngineContext): ToolCall[] | null {
  const calls: ToolCall[] = [];
  for (const part of clauses(text)) {
    const result = one(part, ctx);
    if (!result) return null;
    for (const call of Array.isArray(result) ? result : [result]) {
      // "move it to review and make it urgent" is one update to one issue.
      const last = calls[calls.length - 1];
      if (last?.tool === "update_issues" && call.tool === "update_issues" && JSON.stringify(last.args.keys) === JSON.stringify(call.args.keys)) {
        last.args = { ...last.args, ...call.args };
      } else calls.push(call);
    }
  }
  return calls.length ? calls : null;
}

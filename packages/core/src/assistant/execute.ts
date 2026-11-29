import { backlogIssues, boardColumns, can, compareRank, formatIssueKey, type Issue, type LinkType, type Page, type Workspace } from "@hermione/domain";
import type { Change, ResultOf } from "../changes";
import type { IssueFields } from "../issues";
import { formatDay, parseDuration, priorityLabel, typeLabel } from "../format";
import { currentMember } from "../member";
import { sprintStats } from "../sprint-stats";
import { toolByName, type ToolCall } from "./tools";
import { NEW_ISSUE } from "./engine";
import { catchUp, releaseNotes, retro, spec, statusUpdate } from "./drafts";
import { matchesFilter, parseFilter, type FilterRow } from "../filter";
import { forViewer } from "../pages";
import type { Cleared, ClearPart } from "../trash";
import { localDay } from "../recurring";
import { todayFor } from "../today";
import { similarIssues } from "../triage";
import { quarterOf } from "../goals";

/**
 * Where the executor reads and saves. apps/web passes its server-side library
 * and commit; the single-page app passes its live data (changes show at once).
 */
export type AssistantIO = {
  read(slug: string): Promise<Workspace | null>;
  commit<C extends Change>(slug: string, change: C): Promise<ResultOf<C["type"]>>;
  commitAll(slug: string, changes: Change[]): Promise<unknown[]>;
};

export type StepResult = { tool: string; ok: boolean; text: string };
export type Execution = { steps: StepResult[]; ui: ToolCall[]; changes: number; needsConfirm: ToolCall[] };

const priorities = ["highest", "high", "medium", "low", "lowest"];
const types = ["epic", "story", "task", "bug", "subtask"];

function list(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String);
  if (typeof value === "string" && value) return value.split(/\s*,\s*/);
  return [];
}

/** Resolve "me", "@priya", "Priya", "nobody" to a user id (null for nobody). */
function person(workspace: Workspace, meId: string, raw: unknown): string | null | undefined {
  if (raw === undefined || raw === null) return undefined;
  const value = String(raw).trim().replace(/^@/, "").toLowerCase();
  if (!value) return undefined;
  if (["me", "myself", "i"].includes(value)) return meId;
  if (["nobody", "no one", "none", "unassigned"].includes(value)) return null;
  const exact = workspace.users.find((item) => item.handle.toLowerCase() === value) ?? workspace.users.find((item) => item.name.toLowerCase() === value);
  if (exact) return exact.id;
  // A first name or the start of one: only when it picks out one person.
  for (const match of [(item: Workspace["users"][number]) => item.name.toLowerCase().split(" ")[0] === value, (item: Workspace["users"][number]) => item.name.toLowerCase().startsWith(value) || item.handle.toLowerCase().startsWith(value)]) {
    const found = workspace.users.filter(match);
    if (found.length === 1) return found[0]!.id;
    if (found.length > 1) throw new Error(`There's more than one ${raw}: ${found.map((item) => `@${item.handle} (${item.name})`).join(", ")}. Which one?`);
  }
  throw new Error(`I don't know anyone called ${raw}. People here: ${workspace.users.map((item) => `@${item.handle}`).join(", ")}.`);
}

function status(workspace: Workspace, raw: unknown): string | undefined {
  if (raw === undefined || raw === null || raw === "") return undefined;
  const value = String(raw).toLowerCase().trim();
  const statuses = [...workspace.workflow.statuses].sort((a, b) => a.position - b.position);
  const found =
    statuses.find((item) => item.name.toLowerCase() === value || item.key === value.replace(/\s+/g, "_")) ??
    statuses.find((item) => item.name.toLowerCase().includes(value)) ??
    (/(done|complete|closed|finish)/.test(value) ? statuses.find((item) => item.category === "done") : undefined) ??
    (/(progress|doing|start)/.test(value) ? statuses.find((item) => item.category === "in_progress") : undefined) ??
    (/(to ?do|open|new)/.test(value) ? statuses.find((item) => item.category === "todo") : undefined);
  if (!found) throw new Error(`There's no status called ${raw}.`);
  return found.id;
}

function sprintId(workspace: Workspace, raw: unknown): string | null | undefined {
  if (raw === undefined) return undefined;
  const value = String(raw).toLowerCase().trim();
  const sprints = workspace.sprints ?? [];
  if (value === "backlog" || value === "none" || value === "") return null;
  if (value === "current" || value === "active") {
    if (!workspace.sprint) throw new Error("No sprint is running.");
    return workspace.sprint.id;
  }
  if (value === "next") {
    const next = sprints.filter((sprint) => sprint.state === "future").sort((a, b) => a.startsOn.localeCompare(b.startsOn))[0];
    if (!next) throw new Error("There's no planned sprint yet. Ask me to create one.");
    return next.id;
  }
  const named = sprints.find((sprint) => sprint.name.toLowerCase() === value && sprint.state !== "closed");
  if (!named) throw new Error(`There's no open sprint called ${raw}.`);
  return named.id;
}

function findIssue(workspace: Workspace, key: string): Issue {
  const issue = workspace.issues.find((item) => item.key.toUpperCase() === key.toUpperCase());
  if (!issue) throw new Error(`There's no ${key}.`);
  return issue;
}

/** The issue list's filter row for an issue, so the assistant reads queries exactly as the list does. */
function filterRow(workspace: Workspace, issue: Issue): FilterRow {
  const status = workspace.workflow.statuses.find((item) => item.id === issue.statusId);
  return {
    key: issue.key,
    summary: issue.summary,
    type: issue.type,
    statusName: status?.name ?? "",
    priority: issue.priority,
    assigneeId: issue.assigneeId,
    assigneeName: issue.assigneeId ? (workspace.users.find((user) => user.id === issue.assigneeId)?.name ?? null) : null,
    labels: issue.labels,
    dueOn: issue.dueOn,
    points: issue.storyPoints,
    done: status?.category === "done",
    sprintName: issue.sprintId ? ((workspace.sprints ?? []).find((sprint) => sprint.id === issue.sprintId)?.name ?? null) : null,
    updatedAt: issue.updatedAt,
  };
}

const everything = (query: string) => /^\s*(all|everything|\*|any)\s*$/i.test(query);

/** Every issue a filter query matches. "all" means every issue, archived ones too. */
export function issuesMatching(workspace: Workspace, meId: string | null, query: string): Issue[] {
  if (everything(query)) return [...workspace.issues];
  const filter = parseFilter(query);
  if (filter.problems.length) throw new Error(filter.problems.join(" "));
  const ctx = { meId, today: localDay(), currentSprint: workspace.sprint?.name ?? null, handles: Object.fromEntries(workspace.users.map((user) => [user.id, user.handle])) };
  return workspace.issues.filter((issue) => !issue.archived && matchesFilter(filterRow(workspace, issue), filter, ctx));
}

/** The issues a call is about: its keys, or what its query matches. */
function targets(workspace: Workspace, meId: string, a: Record<string, unknown>): Issue[] {
  const keys = list(a.keys);
  if (keys.length) return keys.map((key) => findIssue(workspace, key));
  const query = typeof a.query === "string" ? a.query.trim() : "";
  if (!query) throw new Error("Which issues? Name them (HER-5) or describe them (“all bugs in review”).");
  const found = issuesMatching(workspace, meId, query);
  if (!found.length) throw new Error(`No issues match “${query}”, so nothing changed.`);
  return found;
}

const bulkTools = new Set(["update_issues", "archive_issues", "delete_issues"]);

/**
 * Before anything is shown or run, turn queries into the issue keys they match
 * right now, and count what clearing the project would remove, so a plan or a
 * confirmation names exactly what will change.
 */
const pageTools = new Set(["update_page", "read_page", "move_page", "archive_page", "page_privacy", "delete_page", "issues_from_page"]);

export function resolveCalls(workspace: Workspace, meId: string | null, calls: ToolCall[], screen: { page?: string | null } = {}): ToolCall[] {
  return calls.map((call) => {
    let a = call.args;
    // "This page" is the page on screen.
    if (pageTools.has(call.tool) && (typeof a.title !== "string" || !a.title.trim() || /^(this|it|this page|the page)$/i.test(a.title.trim())) && screen.page) {
      a = { ...a, title: screen.page };
      call = { ...call, args: a };
    }
    if (call.tool === "comment" && !a.key && typeof a.page === "string" && /^(this|it|this page)$/i.test(a.page.trim()) && screen.page) {
      call = { ...call, args: { ...a, page: screen.page } };
      a = call.args;
    }
    if (call.tool === "issues_from_page" && typeof a.title === "string") {
      const page = forViewer(workspace, meId).pages.find((item) => item.title.toLowerCase() === String(a.title).toLowerCase());
      if (page) return { ...call, args: { ...a, count: pageItems(page.body).length } };
    }
    if (bulkTools.has(call.tool) && !list(a.keys).length && typeof a.query === "string" && a.query.trim()) {
      try {
        return { ...call, args: { ...a, keys: issuesMatching(workspace, meId, a.query).map((issue) => issue.key) } };
      } catch {
        return call;
      }
    }
    if (call.tool === "clear_project") {
      const parts = clearPartsOf(a.parts);
      const mine = forViewer(workspace, meId).pages.filter((page) => !page.private || page.authorId === meId).length;
      return {
        ...call,
        args: {
          ...a,
          parts,
          counts: {
            issues: parts.includes("issues") ? workspace.issues.length : 0,
            pages: parts.includes("pages") ? mine : 0,
            sprints: parts.includes("sprints") ? (workspace.sprints ?? []).length : 0,
            releases: parts.includes("releases") ? (workspace.releases ?? []).length : 0,
          },
        },
      };
    }
    return call;
  });
}

function clearPartsOf(raw: unknown): ClearPart[] {
  const all: ClearPart[] = ["issues", "pages", "sprints", "releases"];
  const picked = list(raw).map((part) => part.toLowerCase()).filter((part): part is ClearPart => (all as string[]).includes(part));
  return picked.length ? picked : all;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function findPage(workspace: Workspace, meId: string, title: string) {
  const value = title.trim().toLowerCase().replace(/^["“']|["”']$/g, "").replace(/^the\s+/, "").replace(/\s+page$/, "");
  if (!value) throw new Error("Which page? Name it, or open it and ask again.");
  const pages = forViewer(workspace, meId).pages;
  const page = pages.find((item) => item.title.toLowerCase() === value) ?? pages.filter((item) => item.title.toLowerCase().includes(value)).sort((x, y) => x.title.length - y.title.length)[0];
  if (!page) throw new Error(`There's no page called “${title}”.`);
  return page;
}

/** Open checklist items ("- [ ] …"), or plain bullets when a page has no checklist. */
export function pageItems(body: string): string[] {
  const lines = body.split("\n");
  const open = lines.map((line) => /^\s*[-*]\s+\[ \]\s+(.+)$/.exec(line)?.[1]?.trim()).filter((item): item is string => Boolean(item));
  if (open.length) return open.slice(0, 50);
  return lines.map((line) => /^\s*(?:[-*]|\d+[.)])\s+(?!\[[xX]\])(.+)$/.exec(line)?.[1]?.trim()).filter((item): item is string => Boolean(item) && item!.length > 2).slice(0, 50);
}

function findRelease(workspace: Workspace, raw: unknown) {
  const value = String(raw ?? "").trim().toLowerCase();
  const releases = workspace.releases ?? [];
  if (!releases.length) throw new Error("There are no releases yet. Ask me to create one: “create a release called 1.0”.");
  const release =
    value === "next" || value === "upcoming"
      ? releases.filter((item) => !item.released).sort((x, y) => (x.releaseOn ?? "9999").localeCompare(y.releaseOn ?? "9999"))[0]
      : value === "last" || value === "latest"
        ? releases.filter((item) => item.released).sort((x, y) => (y.releaseOn ?? "").localeCompare(x.releaseOn ?? ""))[0]
        : (releases.find((item) => item.name.toLowerCase() === value) ?? releases.find((item) => item.name.toLowerCase().replace(/^v/, "") === value.replace(/^v/, "")) ?? releases.find((item) => item.name.toLowerCase().includes(value)));
  if (!release) throw new Error(`There's no release called ${raw}. Releases: ${releases.map((item) => item.name).join(", ")}.`);
  return release;
}

function findGoal(workspace: Workspace, raw: unknown) {
  const value = String(raw ?? "").trim().toLowerCase();
  const goals = workspace.goals ?? [];
  const goal = goals.find((item) => item.title.toLowerCase() === value) ?? goals.find((item) => item.title.toLowerCase().includes(value));
  if (!goal) throw new Error(goals.length ? `There's no goal called ${raw}. Goals: ${goals.map((item) => item.title).join(", ")}.` : "There are no goals yet. Ask me to add one.");
  return goal;
}

function findSprint(workspace: Workspace, raw: unknown) {
  const id = sprintId(workspace, raw ?? "current");
  const sprint = (workspace.sprints ?? []).find((item) => item.id === id);
  if (!sprint) throw new Error("Which sprint?");
  return sprint;
}

const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const isDay = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);

/** One step up or down the priority scale, or a priority by name. */
function priorityFrom(raw: unknown, current: Issue["priority"]): Issue["priority"] | undefined {
  const value = String(raw ?? "").toLowerCase();
  const at = priorities.indexOf(current);
  if (value === "higher" || value === "raise" || value === "up") return priorities[Math.max(0, at - 1)] as Issue["priority"];
  if (value === "lower" || value === "down") return priorities[Math.min(priorities.length - 1, at + 1)] as Issue["priority"];
  return priorities.includes(value) ? (value as Issue["priority"]) : undefined;
}

const colours: Record<string, string> = { red: "#e5484d", rose: "#e54666", pink: "#d6409f", orange: "#f76b15", amber: "#ffb224", yellow: "#f5d90a", green: "#30a46c", teal: "#12a594", blue: "#0090ff", indigo: "#3e63dd", violet: "#6e56cf", purple: "#8e4ec6", grey: "#8b8d98", gray: "#8b8d98", slate: "#8b8d98", brown: "#ad7f58" };

/** "@sam" or "@Priya" in a comment, written as the person's real handle so the mention reaches them. */
function mentions(workspace: Workspace, text: string): string {
  return text.replace(/@([A-Za-z][\w-]{1,31})/g, (whole, name: string) => {
    const lower = name.toLowerCase();
    const user = workspace.users.find((item) => item.handle.toLowerCase() === lower) ?? (workspace.users.filter((item) => item.name.toLowerCase().split(" ")[0] === lower).length === 1 ? workspace.users.find((item) => item.name.toLowerCase().split(" ")[0] === lower) : undefined);
    return user ? `@${user.handle}` : whole;
  });
}

const statusName = (workspace: Workspace, issue: Issue) => workspace.workflow.statuses.find((item) => item.id === issue.statusId)?.name ?? "";
const isDone = (workspace: Workspace, issue: Issue) => workspace.workflow.statuses.find((item) => item.id === issue.statusId)?.category === "done";

/** Waiting on another open issue, or in a status or label called blocked. */
function isBlocked(workspace: Workspace, issue: Issue): boolean {
  if (isDone(workspace, issue)) return false;
  if (/blocked/i.test(statusName(workspace, issue)) || issue.labels.some((label) => /^blocked$/i.test(label))) return true;
  return (issue.links ?? []).some((link) => link.type === "is_blocked_by" && workspace.issues.some((other) => other.id === link.issueId && !isDone(workspace, other)));
}

function issueLine(workspace: Workspace, issue: Issue): string {
  const statusName = workspace.workflow.statuses.find((item) => item.id === issue.statusId)?.name ?? "";
  const who = issue.assigneeId ? workspace.users.find((user) => user.id === issue.assigneeId)?.name : "unassigned";
  return `- **${issue.key}** ${issue.summary} · ${statusName} · ${priorityLabel[issue.priority]} · ${who}${issue.dueOn ? ` · due ${formatDay(issue.dueOn)}` : ""}`;
}

/**
 * Run tool calls against a workspace. UI calls are handed back for the window
 * to apply. `request` is what the person asked, kept with each field the
 * assistant sets so the issue page can say why (D7).
 */
export async function execute(io: AssistantIO, slug: string, calls: ToolCall[], confirmed = false, request?: string): Promise<Execution> {
  const result: Execution = { steps: [], ui: [], changes: 0, needsConfirm: [] };
  let made: string | null = null;
  for (let call of calls) {
    // "Create a bug, then delete it": "it" is the issue just made.
    if (made && JSON.stringify(call.args).includes(NEW_ISSUE)) call = JSON.parse(JSON.stringify(call).split(`"${NEW_ISSUE}"`).join(JSON.stringify(made))) as ToolCall;
    const spec = toolByName.get(call.tool);
    if (!spec) {
      result.steps.push({ tool: call.tool, ok: false, text: `I can't do “${call.tool}”.` });
      continue;
    }
    if (spec.kind === "ui") {
      result.ui.push(call);
      continue;
    }
    if (spec.confirm && !confirmed) {
      result.needsConfirm.push(call);
      continue;
    }
    try {
      const text = await step(io, slug, call, request);
      result.steps.push({ tool: call.tool, ok: true, text });
      if (call.tool === "create_issue" || call.tool === "clone_issue") made = /\*\*([A-Z][A-Z0-9]{1,9}-\d+)\*\*/.exec(text.replace(/^Copied \*\*[^*]+\*\*/, ""))?.[1] ?? made;
      if (spec.kind === "write") result.changes += 1;
    } catch (error) {
      result.steps.push({ tool: call.tool, ok: false, text: error instanceof Error ? error.message : "That didn't work." });
    }
  }
  return result;
}

async function step(io: AssistantIO, slug: string, call: ToolCall, request?: string): Promise<string> {
  const workspace = await io.read(slug);
  if (!workspace) throw new Error("This project no longer exists.");
  const me = currentMember(workspace);
  if (!me) throw new Error("Set up your profile first.");
  const meId = me.user.id;
  const allowed = (action: Parameters<typeof can>[1]) => {
    if (!can(me.membership, action)) throw new Error("You don't have permission to do that here.");
  };
  const a = call.args;

  switch (call.tool) {
    case "search_issues": {
      const today = localDay();
      const statusId = a.status ? status(workspace, a.status) : undefined;
      const assignee = a.assignee !== undefined ? person(workspace, meId, a.assignee) : undefined;
      const text = typeof a.text === "string" ? a.text.toLowerCase().trim() : "";
      const release = a.release !== undefined && a.release !== "" ? findRelease(workspace, a.release) : undefined;
      const base = typeof a.query === "string" && a.query.trim() ? issuesMatching(workspace, meId, a.query) : workspace.issues;
      // Done work is left out unless the request is about done work.
      const wantsDone = statusId !== undefined || (typeof a.query === "string" && /\b(is:done|is:closed|status:done|status:closed|updated)/.test(a.query)) || release !== undefined;
      const found = base
        .filter((issue) => !issue.archived)
        .filter((issue) => statusId === undefined || issue.statusId === statusId)
        .filter((issue) => assignee === undefined || issue.assigneeId === assignee)
        .filter((issue) => !a.priority || issue.priority === a.priority)
        .filter((issue) => !a.type || issue.type === a.type)
        .filter((issue) => !a.overdue || (issue.dueOn && issue.dueOn < today && !isDone(workspace, issue)))
        .filter((issue) => !a.blocked || isBlocked(workspace, issue))
        .filter((issue) => !release || issue.releaseId === release.id)
        .filter((issue) => !text || `${issue.key} ${issue.summary} ${issue.description} ${issue.labels.join(" ")}`.toLowerCase().includes(text))
        .filter((issue) => wantsDone || !isDone(workspace, issue))
        .sort((x, y) => priorities.indexOf(x.priority) - priorities.indexOf(y.priority) || compareRank(x.rank, y.rank));
      const pages =
        a.include_pages && text
          ? forViewer(workspace, meId).pages.filter((page) => page.status !== "archived" && `${page.title} ${page.body}`.toLowerCase().includes(text)).slice(0, 5)
          : [];
      const pageLines = pages.length ? `\n\nPages that mention “${a.text}”:\n${pages.map((page) => `- [${page.title}](/w/${slug}/pages/${page.slug})`).join("\n")}` : "";
      const what = typeof a.query === "string" && a.query.trim() ? ` “${a.query}”` : "";
      if (found.length === 0) return `No open issues match${what}.${pageLines}`;
      const shown = found.slice(0, 15);
      return `Found ${found.length}${found.length > shown.length ? ` (showing the ${shown.length} most important)` : ""}:\n${shown.map((issue) => issueLine(workspace, issue)).join("\n")}${pageLines}`;
    }

    case "summarize": {
      const scope = String(a.scope ?? "sprint");
      const open = workspace.issues.filter((issue) => !issue.archived && !isDone(workspace, issue));
      if (scope === "mine") {
        const mine = open.filter((issue) => issue.assigneeId === meId);
        if (!mine.length) return "Nothing is assigned to you right now.";
        return `You have ${mine.length} open:\n${mine.map((issue) => issueLine(workspace, issue)).join("\n")}`;
      }
      if (scope === "today" || scope === "next") {
        const list = todayFor(workspace, meId, localDay());
        const why = { late: "late", today: "due today", doing: "in progress", "": "" } as const;
        if (scope === "next") {
          // Your most urgent unfinished work first; then the top of the sprint nobody has.
          const pick = list[0]?.issue ?? open.filter((issue) => issue.sprintId === workspace.sprint?.id && !issue.assigneeId).sort((x, y) => priorities.indexOf(x.priority) - priorities.indexOf(y.priority) || compareRank(x.rank, y.rank))[0];
          if (!pick) return "You're clear: nothing assigned to you, and nothing unclaimed in the sprint.";
          const reason = list[0] ? why[list[0].why] || `${priorityLabel[pick.priority].toLowerCase()} priority` : "unclaimed in the sprint, highest priority";
          return `Next: **${pick.key}** ${pick.summary} (${reason}).${list.length > 1 ? `\n\nAfter that:\n${list.slice(1, 4).map(({ issue }) => issueLine(workspace, issue)).join("\n")}` : ""}`;
        }
        if (!list.length) return "Nothing is late, due today or in progress for you.";
        return `Today:\n${list.map(({ issue, why: reason }) => `${issueLine(workspace, issue)}${reason ? ` · **${why[reason]}**` : ""}`).join("\n")}`;
      }
      if (scope === "people") {
        const rows = workspace.users
          .map((user) => {
            const theirs = open.filter((issue) => issue.assigneeId === user.id);
            const doing = theirs.filter((issue) => workspace.workflow.statuses.find((item) => item.id === issue.statusId)?.category === "in_progress");
            return { user, theirs, doing };
          })
          .filter((row) => row.theirs.length);
        const nobody = open.filter((issue) => !issue.assigneeId).length;
        if (!rows.length) return `Nobody has open work assigned.${nobody ? ` ${plural(nobody, "open issue")} unassigned.` : ""}`;
        return `${rows.map(({ user, theirs, doing }) => `- **${user.name}**: ${plural(theirs.length, "open issue")}${doing.length ? `, working on ${doing.map((issue) => issue.key).join(", ")}` : ""}`).join("\n")}${nobody ? `\n- **Unassigned**: ${plural(nobody, "issue")}` : ""}`;
      }
      if (scope === "velocity") {
        const closed = (workspace.sprints ?? []).filter((sprint) => sprint.state === "closed" && sprint.report).slice(-5);
        if (!closed.length) return "No sprint has been completed yet, so there's no velocity to show.";
        const done = closed.map((sprint) => sprint.report!.completedPoints ?? 0);
        const average = Math.round(done.reduce((sum, n) => sum + n, 0) / done.length);
        return `Velocity: about **${average} points** a sprint over the last ${plural(closed.length, "sprint")} (${closed.map((sprint, i) => `${sprint.name}: ${done[i]}`).join(", ")}).`;
      }
      if (scope === "release") {
        const release = findRelease(workspace, a.release ?? "next");
        const inIt = workspace.issues.filter((issue) => !issue.archived && issue.releaseId === release.id);
        const left = inIt.filter((issue) => !isDone(workspace, issue));
        return `**${release.name}**${release.released ? " (released)" : release.releaseOn ? `, due ${formatDay(release.releaseOn)}` : ""}: ${plural(inIt.length, "issue")}, ${left.length} still open.${inIt.length ? `\n${inIt.slice(0, 15).map((issue) => issueLine(workspace, issue)).join("\n")}` : ""}`;
      }
      if (scope === "project") {
        const live = workspace.issues.filter((issue) => !issue.archived);
        const bugs = open.filter((issue) => issue.type === "bug").length;
        const late = open.filter((issue) => issue.dueOn && issue.dueOn < localDay()).length;
        return `${workspace.project.name} has ${plural(live.length, "issue")}: ${open.length} open (${plural(bugs, "bug")}${late ? `, ${late} late` : ""}) and ${live.length - open.length} done. ${workspace.sprint ? `${workspace.sprint.name} is running.` : "No sprint is running."}`;
      }
      if (!workspace.sprint) return "No sprint is running. Ask me to plan one.";
      const stats = sprintStats(workspace);
      const columns = boardColumns(workspace);
      const lines = columns.map((column) => `- **${column.status.name}**: ${column.issues.map((issue) => issue.key).join(", ") || "nothing"}`);
      const pace = stats.elapsed !== null && stats.progress + 0.1 < stats.elapsed ? " It's behind the ideal pace, so finishing on time is at risk." : stats.elapsed !== null ? " It's on pace." : "";
      const goal = workspace.sprint.goal?.trim() ? `\nGoal: ${workspace.sprint.goal.trim()}` : "";
      return `**${workspace.sprint.name}**: ${Math.round(stats.progress * 100)}% of points done (${stats.donePoints}/${stats.points}, ${Math.max(0, stats.points - stats.donePoints)} left), ${stats.daysLeft} days left.${pace}${goal}\n${lines.join("\n")}`;
    }

    case "issue_details": {
      const issue = findIssue(workspace, String(a.key ?? ""));
      const name = (id: string | null | undefined) => (id ? (workspace.users.find((user) => user.id === id)?.name ?? "someone") : "nobody");
      const sprint = issue.sprintId ? (workspace.sprints ?? []).find((item) => item.id === issue.sprintId)?.name : null;
      const release = issue.releaseId ? (workspace.releases ?? []).find((item) => item.id === issue.releaseId)?.name : null;
      const parent = issue.parentId ? workspace.issues.find((item) => item.id === issue.parentId) : null;
      const children = workspace.issues.filter((item) => item.parentId === issue.id && !item.archived);
      const linkWords: Record<string, string> = { blocks: "Blocks", is_blocked_by: "Blocked by", relates: "Relates to", duplicates: "Duplicates", is_duplicated_by: "Duplicated by" };
      const links = (issue.links ?? []).map((link) => `${linkWords[link.type] ?? link.type} ${workspace.issues.find((item) => item.id === link.issueId)?.key ?? "?"}`);
      const logged = (issue.worklogs ?? []).reduce((sum, log) => sum + log.minutes, 0);
      const facts = [
        `${typeLabel[issue.type]} · ${statusName(workspace, issue)} · ${priorityLabel[issue.priority]} priority`,
        `Assigned to ${name(issue.assigneeId)}, reported by ${name(issue.reporterId)}`,
        issue.storyPoints !== null ? `${issue.storyPoints} points` : "",
        issue.startOn ? `Starts ${formatDay(issue.startOn)}` : "",
        issue.dueOn ? `Due ${formatDay(issue.dueOn)}${!isDone(workspace, issue) && issue.dueOn < localDay() ? " (late)" : ""}` : "No due date",
        sprint ? `In ${sprint}` : "In the backlog",
        release ? `For ${release}` : "",
        issue.labels.length ? `Labels: ${issue.labels.join(", ")}` : "",
        logged ? `${Math.floor(logged / 60)}h ${logged % 60}m logged` : "",
        issue.archived ? "Archived" : "",
      ].filter(Boolean);
      const description = issue.description.trim();
      const comments = issue.comments.slice(-3).map((comment) => `- ${name(comment.authorId)}: ${comment.body.replace(/\s+/g, " ").slice(0, 200)}`);
      return [
        `**${issue.key}** ${issue.summary}`,
        facts.join(" · "),
        description ? `${description.slice(0, 600)}${description.length > 600 ? "…" : ""}` : "_No description._",
        parent ? `Part of **${parent.key}** ${parent.summary}.` : "",
        children.length ? `Subtasks: ${children.map((child) => `**${child.key}** ${child.summary} (${statusName(workspace, child)})`).join("; ")}.` : "",
        links.length ? `${links.join(", ")}.` : "",
        comments.length ? `Latest comments:\n${comments.join("\n")}` : "No comments yet.",
      ]
        .filter(Boolean)
        .join("\n\n");
    }

    case "similar_issues": {
      const issue = a.key ? findIssue(workspace, String(a.key)) : null;
      const text = issue ? issue.summary : String(a.text ?? "");
      if (!text.trim()) throw new Error("Which issue, or what is it about?");
      const found = similarIssues(text, workspace.issues.filter((item) => !item.archived && item.id !== issue?.id), 5);
      if (!found.length) return `Nothing looks like ${issue ? `**${issue.key}**` : `“${text}”`}.`;
      return `These look similar${issue ? ` to **${issue.key}**` : ""}:\n${found.map((item) => issueLine(workspace, item)).join("\n")}${issue ? `\n\nIf one is the same, say “${issue.key} duplicates ${found[0]!.key}”.` : ""}`;
    }

    case "create_issue": {
      const summary = String(a.summary ?? "").trim().slice(0, 255);
      if (!summary) throw new Error("What should the issue say?");
      const parent = a.parent ? findIssue(workspace, String(a.parent)) : null;
      const sprint = sprintId(workspace, a.sprint);
      const release = a.release && a.release !== "none" ? findRelease(workspace, a.release) : null;
      const type = types.includes(String(a.type)) ? (a.type as Issue["type"]) : parent && parent.type !== "epic" ? "subtask" : "task";
      const { key } = await io.commit(slug, {
        type: "issue.create",
        via: "with the assistant",
        fields: {
          summary,
          type,
          description: typeof a.description === "string" ? a.description : "",
          ...(status(workspace, a.status) ? { statusId: status(workspace, a.status) } : {}),
          priority: priorityFrom(a.priority, "medium") ?? "medium",
          assigneeId: person(workspace, meId, a.assignee) ?? null,
          parentId: parent?.id ?? null,
          sprintId: sprint === undefined ? (parent?.sprintId ?? null) : sprint,
          storyPoints: Number.isInteger(a.points) ? Math.max(0, Math.min(100, a.points as number)) : null,
          dueOn: isDay(a.due) ? a.due : null,
          startOn: isDay(a.start) ? a.start : null,
          releaseId: release?.id ?? null,
          labels: list(a.labels),
        },
      });
      return `Created **${key}** “${summary}”${parent ? ` under **${parent.key}**` : ""}.`;
    }

    case "clone_issue": {
      const from = findIssue(workspace, String(a.key ?? ""));
      const summary = typeof a.summary === "string" && a.summary.trim() ? a.summary.trim() : from.summary;
      const todo = [...workspace.workflow.statuses].sort((x, y) => x.position - y.position).find((item) => item.category === "todo");
      const { key } = await io.commit(slug, {
        type: "issue.create",
        via: "with the assistant",
        fields: { summary: summary.slice(0, 255), type: from.type, description: from.description, priority: from.priority, assigneeId: from.assigneeId, parentId: from.parentId, sprintId: from.sprintId, storyPoints: from.storyPoints, dueOn: from.dueOn, labels: [...from.labels], releaseId: from.releaseId ?? null, ...(todo ? { statusId: todo.id } : {}) },
      });
      return `Copied **${from.key}** as **${key}**.`;
    }

    case "update_issues": {
      const picked = targets(workspace, meId, a);
      const statusIdValue = status(workspace, a.status);
      const assignee = person(workspace, meId, a.assignee);
      const sprint = sprintId(workspace, a.sprint);
      const release = a.release === undefined || a.release === null ? undefined : a.release === "none" || a.release === "" ? null : findRelease(workspace, a.release).id;
      const parent = a.parent === undefined || a.parent === null ? undefined : a.parent === "none" || a.parent === "" ? null : findIssue(workspace, String(a.parent));
      const goal = a.goal === undefined || a.goal === null ? undefined : a.goal === "none" || a.goal === "" ? null : findGoal(workspace, a.goal).id;
      const changes: Change[] = picked.map((issue) => {
        const fields: Partial<IssueFields> = {};
        if (statusIdValue) fields.statusId = statusIdValue;
        const priority = a.priority ? priorityFrom(a.priority, issue.priority) : undefined;
        if (priority) fields.priority = priority;
        if (a.type && types.includes(String(a.type))) fields.type = a.type as Issue["type"];
        if (assignee !== undefined) fields.assigneeId = assignee;
        if (Number.isInteger(a.points)) fields.storyPoints = Math.max(0, Math.min(100, a.points as number));
        if (a.points === null) fields.storyPoints = null;
        if (typeof a.due === "string") fields.dueOn = isDay(a.due) ? a.due : null;
        if (Number.isInteger(a.due_shift_days)) {
          if (!issue.dueOn) throw new Error(`${issue.key} has no due date to move. Give it one: “${issue.key} is due friday”.`);
          fields.dueOn = addDays(issue.dueOn, a.due_shift_days as number);
        }
        if (typeof a.start === "string") fields.startOn = isDay(a.start) ? a.start : null;
        if (sprint !== undefined) fields.sprintId = sprint;
        if (typeof a.summary === "string" && a.summary.trim()) fields.summary = a.summary.trim().slice(0, 255);
        if (typeof a.description === "string") fields.description = a.description;
        if (typeof a.append_description === "string" && a.append_description.trim()) fields.description = [issue.description.trim(), a.append_description.trim()].filter(Boolean).join("\n\n");
        if (parent !== undefined) {
          if (parent && parent.id === issue.id) throw new Error("An issue can't be its own parent.");
          fields.parentId = parent?.id ?? null;
        }
        if (release !== undefined) fields.releaseId = release;
        const add = list(a.add_labels);
        const removeAll = list(a.remove_labels).includes("*");
        const remove = new Set(list(a.remove_labels).map((label) => label.toLowerCase()));
        if (add.length || remove.size) fields.labels = [...new Set([...(removeAll ? [] : issue.labels.filter((label) => !remove.has(label.toLowerCase()))), ...add])];
        return { type: "issue.update", issueIds: [issue.id], fields, via: request ? `the assistant: “${request.slice(0, 200)}”` : "the assistant" };
      });
      const all: Change[] = goal !== undefined ? [...changes, { type: "goal.link", issueIds: picked.map((issue) => issue.id), goalId: goal }] : changes;
      if (changes.every((change) => change.type === "issue.update" && !Object.keys(change.fields).length) && goal === undefined) throw new Error("What should I change? Say the new status, person, priority, date or label.");
      await io.commitAll(slug, all);
      const names = picked.length > 8 ? plural(picked.length, "issue") : picked.map((issue) => `**${issue.key}**`).join(", ");
      const first = changes[0]?.type === "issue.update" ? changes[0].fields : {};
      const said = [
        first.statusId ? `moved to ${workspace.workflow.statuses.find((item) => item.id === first.statusId)?.name}` : "",
        "assigneeId" in first ? (first.assigneeId ? `assigned to ${workspace.users.find((user) => user.id === first.assigneeId)?.name}` : "unassigned") : "",
        first.priority ? `${first.priority} priority` : "",
        "dueOn" in first && picked.length === 1 ? (first.dueOn ? `due ${formatDay(first.dueOn)}` : "no due date") : "",
        "startOn" in first && picked.length === 1 ? (first.startOn ? `starts ${formatDay(first.startOn)}` : "no start date") : "",
        "parentId" in first ? (first.parentId ? `under ${parent && parent !== null ? parent.key : ""}` : "no parent") : "",
      ].filter(Boolean);
      return `Updated ${names}${said.length ? `: ${said.join(", ")}` : ""}.`;
    }

    case "rank_issue": {
      const issue = findIssue(workspace, String(a.key ?? ""));
      const peers = (issue.sprintId ? workspace.issues.filter((item) => item.sprintId === issue.sprintId && !item.archived) : backlogIssues(workspace)).sort((x, y) => compareRank(x.rank, y.rank));
      const before = a.before ? findIssue(workspace, String(a.before)) : a.position === "bottom" ? null : (peers.find((item) => item.id !== issue.id) ?? null);
      await io.commit(slug, { type: "issue.rank", issueId: issue.id, beforeId: before?.id ?? null, scope: peers.map((item) => item.id) });
      const where = issue.sprintId ? "its sprint" : "the backlog";
      return a.before ? `Moved **${issue.key}** above **${before!.key}**.` : `Moved **${issue.key}** to the ${a.position === "bottom" ? "bottom" : "top"} of ${where}.`;
    }

    case "comment": {
      const text = mentions(workspace, String(a.text ?? "").trim());
      if (!text) throw new Error("What should the comment say?");
      if (a.page && !a.key) {
        const page = findPage(workspace, meId, String(a.page));
        await io.commit(slug, { type: "comment.add", target: "page", targetId: page.id, body: text });
        return `Commented on “${page.title}”.`;
      }
      const issue = findIssue(workspace, String(a.key ?? ""));
      await io.commit(slug, { type: "comment.add", target: "issue", targetId: issue.id, body: text });
      return `Commented on **${issue.key}**.`;
    }

    case "delete_comment": {
      const issue = findIssue(workspace, String(a.key ?? ""));
      if (a.all === true) {
        // Only your own: other people's comments are theirs to delete.
        const yours = issue.comments.filter((comment) => comment.authorId === meId);
        if (!yours.length) throw new Error(`You haven't commented on ${issue.key}.`);
        await io.commitAll(slug, yours.map((comment) => ({ type: "comment.delete", target: "issue", targetId: issue.id, commentId: comment.id })));
        const others = issue.comments.length - yours.length;
        return `Deleted your ${plural(yours.length, "comment")} on **${issue.key}**.${others ? ` Left ${plural(others, "comment")} by other people.` : ""}`;
      }
      const mine = [...issue.comments].reverse().find((comment) => comment.authorId === meId);
      if (!mine) throw new Error(`You haven't commented on ${issue.key}.`);
      await io.commit(slug, { type: "comment.delete", target: "issue", targetId: issue.id, commentId: mine.id });
      return `Deleted your comment on **${issue.key}**: “${mine.body.slice(0, 60)}${mine.body.length > 60 ? "…" : ""}”.`;
    }

    case "log_work": {
      const issue = findIssue(workspace, String(a.key ?? ""));
      const time = String(a.time ?? "").trim();
      if (!parseDuration(time)) throw new Error(`I couldn't read “${time}” as time. Try “2h” or “1h 30m”.`);
      await io.commit(slug, { type: "worklog.add", issueId: issue.id, spent: time, note: typeof a.note === "string" ? a.note : "" });
      return `Logged ${time} on **${issue.key}**.`;
    }

    case "watch_issue":
    case "vote_issue": {
      const issue = findIssue(workspace, String(a.key ?? ""));
      const watch = call.tool === "watch_issue";
      const now = watch ? (issue.watcherIds ?? []).includes(meId) : (issue.votes ?? []).includes(meId);
      const want = a.on !== false;
      if (now === want) return watch ? `You're ${want ? "already" : "not"} watching **${issue.key}**.` : `You ${want ? "already voted" : "haven't voted"} for **${issue.key}**.`;
      await io.commit(slug, watch ? { type: "issue.watch", issueId: issue.id } : { type: "issue.vote", issueId: issue.id });
      return watch ? (want ? `Watching **${issue.key}**; its changes come to your inbox.` : `Stopped watching **${issue.key}**.`) : want ? `Voted for **${issue.key}**.` : `Took your vote back from **${issue.key}**.`;
    }

    case "unlink_issues": {
      const from = findIssue(workspace, String(a.key ?? ""));
      const to = findIssue(workspace, String(a.other ?? ""));
      const links = (from.links ?? []).filter((link) => link.issueId === to.id);
      if (!links.length) throw new Error(`${from.key} and ${to.key} aren't linked.`);
      await io.commitAll(slug, links.map((link) => ({ type: "link.remove", issueId: from.id, linkType: link.type, otherId: to.id })));
      return `Unlinked **${from.key}** and **${to.key}**.`;
    }

    case "triage_issues": {
      const waiting = workspace.issues.filter((issue) => issue.triage && !issue.archived);
      const picked = a.all === true || !list(a.keys).length ? waiting : list(a.keys).map((key) => findIssue(workspace, key));
      if (!picked.length) return "Nothing is waiting in Triage.";
      const decision = ["accept", "snooze", "decline"].includes(String(a.decision)) ? (a.decision as "accept" | "snooze" | "decline") : "accept";
      const until = decision === "snooze" ? (isDay(a.until) ? a.until : addDays(localDay(), 7)) : undefined;
      await io.commit(slug, { type: "issue.triage", issueIds: picked.map((issue) => issue.id), decision, ...(until ? { until } : {}) });
      const done = { accept: "Accepted", snooze: `Snoozed until ${until ? formatDay(until) : ""}`, decline: "Declined" }[decision];
      return `${done}: ${picked.length > 8 ? plural(picked.length, "issue") : picked.map((issue) => `**${issue.key}**`).join(", ")}.`;
    }

    case "create_sprint": {
      const sprints = workspace.sprints ?? [];
      const last = sprints.map((sprint) => sprint.endsOn).sort().pop();
      const start = last ? new Date(Date.parse(`${last}T00:00:00Z`) + 86400000) : new Date();
      const weeks = Number.isInteger(a.weeks) ? Math.max(1, Math.min(6, a.weeks as number)) : 2;
      const end = new Date(start.getTime() + (weeks * 7 - 1) * 86400000);
      const name = typeof a.name === "string" && a.name.trim() ? a.name.trim().slice(0, 80) : `Sprint ${sprints.length + 1}`;
      await io.commit(slug, { type: "sprint.create", name, goal: typeof a.goal === "string" ? a.goal : "", startsOn: start.toISOString().slice(0, 10), endsOn: end.toISOString().slice(0, 10) });
      return `Planned **${name}**, ${formatDay(start.toISOString())} – ${formatDay(end.toISOString())}.`;
    }

    case "plan_sprint": {
      let target: string | null | undefined;
      try {
        target = sprintId(workspace, a.sprint ?? "next");
      } catch {
        if ((a.sprint ?? "next") !== "next") throw new Error("That sprint doesn't exist.");
        await step(io, slug, { tool: "create_sprint", args: {} });
        target = sprintId((await io.read(slug))!, "next");
      }
      const fresh = (await io.read(slug))!;
      const sprint = (fresh.sprints ?? []).find((item) => item.id === target)!;
      const open = new Set((fresh.sprints ?? []).filter((item) => item.state !== "closed").map((item) => item.id));
      const done = new Set(fresh.workflow.statuses.filter((item) => item.category === "done").map((item) => item.id));
      let picked: Issue[];
      if (list(a.keys).length) {
        picked = list(a.keys).map((key) => findIssue(fresh, key));
      } else {
        const budget = Number.isInteger(a.points) ? (a.points as number) : 20;
        const candidates = fresh.issues
          .filter((issue) => !issue.archived && !done.has(issue.statusId) && (!issue.sprintId || !open.has(issue.sprintId)) && issue.type !== "epic")
          .sort((x, y) => priorities.indexOf(x.priority) - priorities.indexOf(y.priority) || compareRank(x.rank, y.rank));
        picked = [];
        let total = 0;
        for (const issue of candidates) {
          const points = issue.storyPoints ?? 1;
          if (total + points > budget) continue;
          picked.push(issue);
          total += points;
        }
      }
      if (!picked.length) return `Nothing in the backlog fits ${sprint.name}.`;
      await io.commit(slug, { type: "sprint.plan", issueIds: picked.map((issue) => issue.id), sprintId: sprint.id });
      const points = picked.reduce((sum, issue) => sum + (issue.storyPoints ?? 0), 0);
      return `Planned ${picked.length} issues (${points} pts) into **${sprint.name}**: ${picked.map((issue) => issue.key).join(", ")}.`;
    }

    case "start_sprint": {
      if (workspace.sprint) throw new Error(`${workspace.sprint.name} is still running. Complete it first.`);
      const future = (workspace.sprints ?? []).filter((item) => item.state === "future").sort((x, y) => x.startsOn.localeCompare(y.startsOn));
      const named = typeof a.sprint === "string" && !["next", "current", ""].includes(a.sprint.toLowerCase()) ? future.find((item) => item.name.toLowerCase() === String(a.sprint).toLowerCase() || item.name.toLowerCase().endsWith(` ${String(a.sprint).toLowerCase()}`)) : undefined;
      if (typeof a.sprint === "string" && !["next", "current", ""].includes(a.sprint.toLowerCase()) && !named) throw new Error(`There's no planned sprint called ${a.sprint}.${future.length ? ` Planned: ${future.map((item) => item.name).join(", ")}.` : ""}`);
      const next = named ?? future[0];
      if (!next) throw new Error("There's no planned sprint to start. Ask me to create one.");
      await io.commit(slug, { type: "sprint.start", sprintId: next.id });
      return `Started **${next.name}**.`;
    }

    case "update_sprint": {
      const sprint = findSprint(workspace, a.sprint ?? "current");
      let endsOn = isDay(a.ends) ? a.ends : sprint.endsOn;
      if (Number.isInteger(a.extend_days)) endsOn = addDays(sprint.endsOn, a.extend_days as number);
      if (endsOn < sprint.startsOn) throw new Error("A sprint can't end before it starts.");
      const name = typeof a.name === "string" && a.name.trim() ? a.name.trim().slice(0, 80) : sprint.name;
      const goal = typeof a.goal === "string" ? a.goal.trim() : sprint.goal;
      await io.commit(slug, { type: "sprint.update", sprintId: sprint.id, name, goal, startsOn: sprint.startsOn, endsOn });
      const said = [name !== sprint.name ? `renamed to ${name}` : "", goal !== sprint.goal ? (goal ? `goal: “${goal}”` : "goal cleared") : "", endsOn !== sprint.endsOn ? `ends ${formatDay(endsOn)}` : ""].filter(Boolean);
      return `Updated **${sprint.name}**${said.length ? `: ${said.join(", ")}` : ""}.`;
    }

    case "delete_sprint": {
      const value = String(a.sprint ?? "next");
      const sprint = findSprint(workspace, value);
      if (sprint.state !== "future") throw new Error(`${sprint.name} has ${sprint.state === "active" ? "started" : "finished"}; only a planned sprint can be deleted.`);
      await io.commit(slug, { type: "sprint.delete", sprintId: sprint.id });
      return `Deleted **${sprint.name}**; its issues are back in the backlog.`;
    }

    case "complete_sprint": {
      const active = workspace.sprint;
      if (!active) throw new Error("No sprint is running.");
      const future = (workspace.sprints ?? []).filter((item) => item.state === "future").sort((x, y) => x.startsOn.localeCompare(y.startsOn))[0];
      await io.commit(slug, { type: "sprint.complete", sprintId: active.id, destination: a.unfinished === "next" ? (future?.id ?? "new") : "backlog" });
      return `Completed **${active.name}**. Unfinished work went to ${a.unfinished === "next" ? "the next sprint" : "the backlog"}.`;
    }

    case "create_page": {
      const title = String(a.title ?? "").trim().slice(0, 200) || "Untitled";
      const parent = typeof a.parent === "string" ? workspace.pages.find((page) => page.title.toLowerCase() === a.parent!.toString().toLowerCase()) : undefined;
      const created = await io.commit(slug, {
        type: "page.create",
        title,
        body: typeof a.body === "string" ? a.body : "## Summary\n\n\n## Details\n\n",
        parentId: parent?.id ?? null,
        icon: "📝",
      });
      return `Created the page [${title}](/w/${slug}/pages/${created.slug}).`;
    }

    case "draft": {
      const draft = a.kind === "release_notes" ? releaseNotes(workspace, a.release) : a.kind === "status_update" ? statusUpdate(workspace) : a.kind === "spec" ? spec(workspace, findIssue(workspace, String(a.key ?? ""))) : retro(workspace, a.sprint);
      const icon = a.kind === "release_notes" ? "🚀" : a.kind === "status_update" ? "📣" : a.kind === "spec" ? "📐" : "🔁";
      const created = await io.commit(slug, { type: "page.create", title: draft.title, body: draft.body, parentId: null, icon });
      return `Drafted [${draft.title}](/w/${slug}/pages/${created.slug}) from the project's data. Have a read and fill in the blanks.`;
    }

    case "create_release": {
      const name = String(a.name ?? "").trim().slice(0, 80);
      if (!name) throw new Error("What should the release be called?");
      if ((workspace.releases ?? []).some((item) => item.name.toLowerCase() === name.toLowerCase())) throw new Error(`There's already a release called ${name}.`);
      await io.commit(slug, { type: "release.save", name, description: typeof a.description === "string" ? a.description : "", releaseOn: isDay(a.date) ? a.date : "" });
      return `Added the release **${name}**${isDay(a.date) ? `, due ${formatDay(a.date)}` : ""}. Add work to it with “add HER-5 to ${name}”.`;
    }

    case "update_release": {
      const release = findRelease(workspace, a.release);
      const changes: Change[] = [];
      const name = typeof a.name === "string" && a.name.trim() ? a.name.trim() : release.name;
      const date = isDay(a.date) ? a.date : (release.releaseOn ?? "");
      if (name !== release.name || date !== (release.releaseOn ?? "")) changes.push({ type: "release.save", id: release.id, name, description: release.description, releaseOn: date });
      if (typeof a.released === "boolean" && a.released !== release.released) changes.push({ type: "release.set", releaseId: release.id, released: a.released });
      if (!changes.length) return `Nothing to change on **${release.name}**.`;
      await io.commitAll(slug, changes);
      const open = workspace.issues.filter((issue) => issue.releaseId === release.id && !issue.archived && !isDone(workspace, issue)).length;
      return a.released === true ? `Marked **${release.name}** released.${open ? ` ${plural(open, "issue")} in it ${open === 1 ? "is" : "are"} still open.` : ""}` : `Updated **${name}**.`;
    }

    case "delete_release": {
      const release = findRelease(workspace, a.release);
      await io.commit(slug, { type: "release.delete", releaseId: release.id });
      return `Deleted the release **${release.name}**; its issues stay.`;
    }

    case "create_goal": {
      const title = String(a.title ?? "").trim();
      if (!title) throw new Error("What's the goal?");
      const quarter = typeof a.quarter === "string" && /^\d{4}-Q[1-4]$/i.test(a.quarter) ? a.quarter.toUpperCase() : quarterOf(localDay());
      await io.commit(slug, { type: "goal.save", title: title.slice(0, 200), quarter, description: typeof a.description === "string" ? a.description : "" });
      return `Added the goal “${title}” for ${quarter}. Link epics to it with “HER-1 counts towards ${title}”.`;
    }

    case "update_page": {
      const page = findPage(workspace, meId, String(a.title ?? ""));
      const title = typeof a.rename === "string" && a.rename.trim() ? a.rename.trim().slice(0, 200) : page.title;
      let body = page.body;
      if (typeof a.body === "string") body = a.body;
      if (typeof a.append === "string" && a.append.trim()) body = [body.trimEnd(), typeof a.heading === "string" && a.heading.trim() ? `## ${a.heading.trim()}` : "", a.append.trim()].filter(Boolean).join("\n\n") + "\n";
      if (title === page.title && body === page.body) throw new Error("What should change on the page? Give me the text to add, or a new title.");
      const saved = await io.commit(slug, { type: "page.update", pageId: page.id, title, body, parentId: page.parentId, icon: page.icon ?? null });
      return `${title !== page.title ? `Renamed “${page.title}” to [${title}](/w/${slug}/pages/${saved.slug})` : `Updated [${title}](/w/${slug}/pages/${saved.slug})`}${body !== page.body && typeof a.append === "string" ? ": added to the end" : ""}. The old version is in its history.`;
    }

    case "read_page": {
      const page = findPage(workspace, meId, String(a.title ?? ""));
      const headings = page.body.split("\n").filter((line) => /^#{1,3}\s/.test(line)).map((line) => line.replace(/^#+\s*/, ""));
      const words = page.body.split(/\s+/).filter(Boolean).length;
      const text = page.body.trim();
      return [
        `[${page.title}](/w/${slug}/pages/${page.slug}) · ${plural(words, "word")} · updated ${formatDay(page.updatedAt)}`,
        headings.length ? `Sections: ${headings.slice(0, 12).join(" · ")}` : "",
        text ? `${text.slice(0, 1500)}${text.length > 1500 ? "\n\n…" : ""}` : "_This page is empty._",
      ]
        .filter(Boolean)
        .join("\n\n");
    }

    case "move_page": {
      const page = findPage(workspace, meId, String(a.title ?? ""));
      const under = String(a.under ?? "").trim();
      const top = !under || /^(top|root|none|the top( level)?)$/i.test(under);
      const parent = top ? null : findPage(workspace, meId, under);
      if (parent?.id === page.id) throw new Error("A page can't go under itself.");
      for (let up: Page | undefined = parent ?? undefined; up; up = up.parentId ? workspace.pages.find((item) => item.id === up!.parentId) : undefined) {
        if (up.id === page.id) throw new Error(`“${parent!.title}” is inside “${page.title}”, so it can't go there.`);
      }
      await io.commit(slug, { type: "page.move", pageId: page.id, parentId: parent?.id ?? null, beforeId: null });
      return parent ? `Moved “${page.title}” under “${parent.title}”.` : `Moved “${page.title}” to the top level.`;
    }

    case "archive_page": {
      const archived = a.archived !== false;
      const pages = forViewer(workspace, meId).pages;
      const page = a.title ? findPage(workspace, meId, String(a.title)) : undefined;
      if (!page) throw new Error("Which page?");
      if ((page.status === "archived") === archived) return `“${page.title}” is ${archived ? "already" : "not"} archived.`;
      await io.commit(slug, { type: "page.archive", pageId: page.id, archived });
      void pages;
      return archived ? `Archived “${page.title}”. It's out of the way, not deleted.` : `Brought back “${page.title}”.`;
    }

    case "page_privacy": {
      const page = findPage(workspace, meId, String(a.title ?? ""));
      if (page.authorId !== meId) throw new Error("Only the person who wrote a page can make it private.");
      await io.commit(slug, { type: "page.meta", pageId: page.id, private: a.private !== false });
      return a.private !== false ? `“${page.title}” is private: only you can see it.` : `“${page.title}” is shared with the project again.`;
    }

    case "issues_from_page": {
      const page = findPage(workspace, meId, String(a.title ?? ""));
      const items = pageItems(page.body);
      if (!items.length) throw new Error(`“${page.title}” has no open checklist items or bullets to turn into issues.`);
      const type = types.includes(String(a.type)) ? (a.type as Issue["type"]) : "task";
      const made = (await io.commitAll(slug, items.map((summary) => ({ type: "issue.create" as const, via: `from the page “${page.title}”`, fields: { summary: summary.slice(0, 255), type } })))) as { key: string }[];
      return `Made ${plural(made.length, "issue")} from “${page.title}”: ${made.map((item) => `**${item.key}**`).join(", ")}.`;
    }

    case "unarchive_issues": {
      const archived = workspace.issues.filter((issue) => issue.archived);
      const picked = a.all === true || !list(a.keys).length ? archived : list(a.keys).map((key) => findIssue(workspace, key));
      const notArchived = picked.filter((issue) => !issue.archived);
      if (notArchived.length && notArchived.length === picked.length) throw new Error(`${notArchived.map((issue) => issue.key).join(", ")} ${notArchived.length === 1 ? "isn't" : "aren't"} archived.${(workspace.trash ?? []).some((item) => notArchived.some((issue) => item.issue?.key === issue.key)) ? " To bring back deleted issues, say “restore”." : ""}`);
      const back = picked.filter((issue) => issue.archived);
      if (!back.length) return "Nothing is archived.";
      await io.commit(slug, { type: "issue.archive", issueIds: back.map((issue) => issue.id), archived: false });
      return `Brought back ${back.length > 8 ? plural(back.length, "issue") : back.map((issue) => `**${issue.key}**`).join(", ")}.`;
    }

    case "rename_project": {
      allowed("project.manage");
      const name = typeof a.name === "string" && a.name.trim() ? a.name.trim().slice(0, 80) : workspace.project.name;
      const description = typeof a.description === "string" ? a.description : workspace.project.description;
      await io.commit(slug, { type: "project.update", name, description });
      return name !== workspace.project.name ? `Renamed the project to **${name}**.` : "Updated the project's description.";
    }

    case "create_label": {
      const name = String(a.name ?? "").trim().replace(/^#/, "");
      if (!name) throw new Error("What should the label be called?");
      const raw = String(a.color ?? "").toLowerCase();
      const color = /^#[0-9a-f]{6}$/.test(raw) ? raw : (colours[raw] ?? Object.values(colours)[(workspace.labels ?? []).length % Object.values(colours).length]!);
      await io.commit(slug, { type: "label.save", name, color });
      return `Added the label **${name}**.`;
    }

    case "delete_label": {
      const name = String(a.name ?? "").trim().replace(/^#/, "");
      const used = workspace.issues.filter((issue) => issue.labels.some((label) => label.toLowerCase() === name.toLowerCase())).length;
      if (!used && !(workspace.labels ?? []).some((label) => label.name.toLowerCase() === name.toLowerCase())) throw new Error(`There's no label called ${name}.`);
      await io.commit(slug, { type: "label.delete", name });
      return `Deleted the label **${name}**${used ? ` from ${plural(used, "issue")}` : ""}.`;
    }

    case "set_wip_limit": {
      const statusId = status(workspace, a.status);
      if (!statusId) throw new Error("Which column?");
      const limit = Number.isInteger(a.limit) && (a.limit as number) > 0 ? (a.limit as number) : null;
      await io.commit(slug, { type: "board.wip", statusId, limit });
      const columnName = workspace.workflow.statuses.find((item) => item.id === statusId)?.name;
      return limit ? `${columnName} now holds at most ${limit}; the board warns past that.` : `Removed the limit on ${columnName}.`;
    }

    case "save_view": {
      const name = String(a.name ?? "").trim();
      const query = String(a.query ?? "").trim();
      if (!name || !query) throw new Error("A view needs a name and a filter.");
      const filter = parseFilter(query);
      if (filter.problems.length) throw new Error(filter.problems.join(" "));
      await io.commit(slug, { type: "view.save", name, query, page: "issues" });
      return `Saved the view **${name}** (${query}) in Issues.`;
    }

    case "create_recurring": {
      allowed("project.manage");
      const summary = String(a.summary ?? "").trim();
      if (!summary) throw new Error("What should the recurring issue say?");
      const every = ["day", "weekday", "week", "2weeks", "month"].includes(String(a.every)) ? (a.every as "day") : "week";
      const first = isDay(a.first) ? a.first : localDay();
      await io.commit(slug, {
        type: "recurring.save",
        rule: { summary, every, next: first, type: types.includes(String(a.type)) ? (a.type as Issue["type"]) : "task", priority: priorityFrom(a.priority, "medium") ?? "medium", assigneeId: person(workspace, meId, a.assignee) ?? null, labels: list(a.labels) },
      });
      const words = { day: "every day", weekday: "every weekday", week: "every week", "2weeks": "every two weeks", month: "every month" }[every];
      return `“${summary}” will be made ${words}, starting ${formatDay(first)}. Change or pause it in Settings → Recurring.`;
    }

    case "catch_up":
      return catchUp(workspace, a.key, Number.isInteger(a.days) ? Math.max(1, Math.min(60, a.days as number)) : 7);

    case "archive_issues": {
      const issues = targets(workspace, meId, a);
      await io.commit(slug, { type: "issue.archive", issueIds: issues.map((issue) => issue.id), archived: true });
      return issues.length > 8 ? `Archived ${issues.length} issues.` : `Archived ${issues.map((issue) => `**${issue.key}**`).join(", ")}.`;
    }

    case "delete_issues": {
      const issues = targets(workspace, meId, a);
      await io.commit(slug, { type: "issue.delete", issueIds: issues.map((issue) => issue.id) });
      const what = issues.length > 8 ? plural(issues.length, "issue") : issues.map((issue) => `**${issue.key}**`).join(", ");
      return `Deleted ${what}. ${issues.length === 1 ? "It's" : "They're"} in the Trash for 30 days; Undo or “restore ${issues.length === 1 ? issues[0]!.key : "everything from the Trash"}” brings ${issues.length === 1 ? "it" : "them"} back.`;
    }

    case "restore_from_trash": {
      const trash = workspace.trash ?? [];
      if (!trash.length) throw new Error("The Trash is empty.");
      const keys = list(a.keys).map((key) => key.toUpperCase());
      const titles = list(a.pages).map((title) => title.toLowerCase());
      if (a.all !== true && !keys.length && !titles.length) throw new Error("What should I bring back? Name an issue (“restore HER-5”), a page, or say “restore everything from the Trash”.");
      // A page title matches exactly first; only when nothing does, by part of the title.
      const pageMatches = (title: string) => {
        const pages = trash.filter((item) => item.page);
        const exact = pages.filter((item) => item.page!.title.toLowerCase() === title);
        return exact.length ? exact : pages.filter((item) => item.page!.title.toLowerCase().includes(title));
      };
      const wantedPages = new Set(titles.flatMap((title) => pageMatches(title).map((item) => item.id)));
      const picked = a.all === true ? trash : trash.filter((item) => (item.issue && keys.includes(item.issue.key.toUpperCase())) || wantedPages.has(item.id));
      const missing = keys.filter((key) => !trash.some((item) => item.issue?.key.toUpperCase() === key));
      if (!picked.length) throw new Error(`${[...keys, ...list(a.pages)].join(", ")} ${keys.length + titles.length === 1 ? "isn't" : "aren't"} in the Trash.`);
      await io.commit(slug, { type: "trash.restore", ids: picked.map((item) => item.id) });
      const issues = picked.filter((item) => item.kind === "issue").length;
      const pages = picked.length - issues;
      return `Restored ${[issues ? plural(issues, "issue") : "", pages ? plural(pages, "page") : ""].filter(Boolean).join(" and ")} from the Trash.${missing.length ? ` ${missing.join(", ")} wasn't there.` : ""}`;
    }

    case "clear_project": {
      allowed("project.manage");
      const parts = clearPartsOf(a.parts);
      const cleared = (await io.commit(slug, { type: "project.clear", parts })) as Cleared;
      const gone = [
        cleared.issues ? `${plural(cleared.issues, "issue")}` : "",
        cleared.pages ? `${plural(cleared.pages, "page")}` : "",
      ].filter(Boolean);
      const removed = [cleared.sprints ? plural(cleared.sprints, "sprint") : "", cleared.releases ? plural(cleared.releases, "release") : ""].filter(Boolean);
      if (!gone.length && !removed.length) return "The project was already empty.";
      return [
        `Cleared ${workspace.project.name}. You're starting fresh.`,
        gone.length ? `Moved ${gone.join(" and ")} to the Trash (kept 30 days).` : "",
        removed.length ? `Removed ${removed.join(" and ")}.` : "",
        cleared.keptPrivate ? `Left ${plural(cleared.keptPrivate, "private page")} that belong to other people.` : "",
        "Undo below brings it all back.",
      ]
        .filter(Boolean)
        .join(" ");
    }

    case "link_issues": {
      const from = findIssue(workspace, String(a.key ?? ""));
      const to = findIssue(workspace, String(a.other ?? ""));
      if (from.id === to.id) throw new Error("An issue can't be linked to itself.");
      const kinds: LinkType[] = ["blocks", "is_blocked_by", "relates", "duplicates", "is_duplicated_by"];
      const link = (kinds as string[]).includes(String(a.link)) ? (a.link as LinkType) : "relates";
      await io.commit(slug, { type: "link.add", issueId: from.id, linkType: link, otherId: to.id });
      const words: Record<LinkType, string> = { blocks: "blocks", is_blocked_by: "is blocked by", relates: "relates to", duplicates: "duplicates", is_duplicated_by: "is duplicated by" };
      return `Linked: **${from.key}** ${words[link]} **${to.key}**.`;
    }

    case "search_pages": {
      const words = String(a.text ?? "").toLowerCase().split(/\s+/).filter((word) => word.length > 1 && !/^(the|a|an|of|on|in|for|to|and|or|about|our|we|is|what|how|does|do|say|says)$/.test(word));
      if (!words.length) throw new Error("What should I look for in the pages?");
      const pages = forViewer(workspace, meId).pages.filter((page) => page.status !== "archived");
      const scored = pages
        .map((page) => {
          const title = page.title.toLowerCase();
          const body = page.body.toLowerCase();
          const score = words.reduce((sum, word) => sum + (title.includes(word) ? 3 : 0) + (body.includes(word) ? 1 : 0), 0);
          return { page, score };
        })
        .filter((item) => item.score > 0)
        .sort((x, y) => y.score - x.score)
        .slice(0, 5);
      if (!scored.length) return `No page mentions “${a.text}”.`;
      const snippet = (body: string) => {
        const line = body.split("\n").find((text) => words.some((word) => text.toLowerCase().includes(word)) && text.trim());
        return line ? ` — “${line.replace(/^[#>*\-\s]+/, "").trim().slice(0, 160)}”` : "";
      };
      return `Found in ${plural(scored.length, "page")}:\n${scored.map(({ page }) => `- [${page.title}](/w/${slug}/pages/${page.slug})${snippet(page.body)}`).join("\n")}`;
    }

    case "delete_page": {
      const page = findPage(workspace, meId, String(a.title ?? ""));
      await io.commit(slug, { type: "page.delete", pageId: page.id });
      return `Deleted the page “${page.title}”. It's in the Trash for 30 days.`;
    }
  }
  throw new Error(`I can't do ${call.tool} yet.`);
}

const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
/** "Sunday" for 2026-11-29: a small model gets weekdays wrong from a bare date, so it is told. */
const weekdayOf = (day: string) => weekdays[new Date(`${day}T00:00:00Z`).getUTCDay()]!;
/** "Mon 2026-11-30, Tue 2026-12-01, …": so "friday" or "next tuesday" is looked up, not worked out. */
const nextWeek = (day: string) => Array.from({ length: 7 }, (_, i) => addDays(day, i + 1)).map((next) => `${weekdayOf(next).slice(0, 3)} ${next}`).join(", ");

/** A compact description of the workspace for a model's system prompt. */
export function contextFor(workspace: Workspace, meId: string | null, currentKey: string | null, currentPage: string | null = null): string {
  const statuses = [...workspace.workflow.statuses].sort((x, y) => x.position - y.position);
  const name = (id: string | null) => (id ? (workspace.users.find((user) => user.id === id)?.handle ?? "?") : "-");
  const keyOf = (id: string | null | undefined) => (id ? (workspace.issues.find((issue) => issue.id === id)?.key ?? "") : "");
  const release = (id: string | null | undefined) => (id ? ((workspace.releases ?? []).find((item) => item.id === id)?.name ?? "") : "");
  const live = workspace.issues.filter((issue) => !issue.archived);
  // Open work first, then the most recently changed done work, up to 250 rows.
  const rows = [...live.filter((issue) => !isDone(workspace, issue)), ...live.filter((issue) => isDone(workspace, issue)).sort((x, y) => y.updatedAt.localeCompare(x.updatedAt))].slice(0, 250);
  const issues = rows.map((issue) =>
    [
      issue.key,
      issue.summary.slice(0, 90),
      statuses.find((item) => item.id === issue.statusId)?.name,
      issue.priority,
      `@${name(issue.assigneeId)}`,
      `${issue.storyPoints ?? "-"}pts`,
      typeLabel[issue.type],
      issue.dueOn ? `due ${issue.dueOn}` : "",
      issue.labels.length ? `#${issue.labels.join(" #")}` : "",
      issue.parentId ? `in ${keyOf(issue.parentId)}` : "",
      issue.sprintId === workspace.sprint?.id ? "current sprint" : issue.sprintId ? ((workspace.sprints ?? []).find((sprint) => sprint.id === issue.sprintId)?.name ?? "") : "backlog",
      release(issue.releaseId) ? `release ${release(issue.releaseId)}` : "",
      issue.triage ? "in triage" : "",
    ]
      .filter(Boolean)
      .join(" | "),
  );
  const labels = [...new Set(workspace.issues.flatMap((issue) => issue.labels))];
  return [
    `Project: ${workspace.project.name} (key ${workspace.project.key}). Today: ${localDay()} (${weekdayOf(localDay())}). Next 7 days: ${nextWeek(localDay())}.`,
    `You are helping @${name(meId)}.${currentKey ? ` The open issue is ${currentKey}.` : ""}${currentPage ? ` The open page is “${currentPage}”.` : ""}`,
    `Statuses: ${statuses.map((item) => item.name).join(", ")}.`,
    `People: ${workspace.users.map((user) => `@${user.handle} (${user.name})`).join(", ")}.`,
    `Sprints: ${(workspace.sprints ?? []).map((sprint) => `${sprint.name} [${sprint.state}${sprint.goal ? `, goal: ${sprint.goal}` : ""}]`).join(", ") || "none"}.`,
    `Releases: ${(workspace.releases ?? []).map((item) => `${item.name}${item.released ? " [released]" : item.releaseOn ? ` [${item.releaseOn}]` : ""}`).join(", ") || "none"}.`,
    `Goals: ${(workspace.goals ?? []).map((goal) => `${goal.title} (${goal.quarter})`).join(", ") || "none"}.`,
    `Labels: ${labels.join(", ") || "none"}.`,
    `Pages: ${forViewer(workspace, meId).pages.slice(0, 80).map((page) => page.title).join(", ") || "none"}.`,
    `In the Trash: ${(workspace.trash ?? []).length} items.${live.length > rows.length ? ` Showing ${rows.length} of ${live.length} issues; search for the rest.` : ""}`,
    `Issues (key | summary | status | priority | assignee | points | type | …):`,
    ...issues,
  ].join("\n");
}

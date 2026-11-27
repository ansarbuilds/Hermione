import { boardColumns, can, compareRank, formatIssueKey, type Issue, type Workspace } from "@hermione/domain";
import type { Change, ResultOf } from "../changes";
import type { IssueFields } from "../issues";
import { formatDay, priorityLabel, typeLabel } from "../format";
import { currentMember } from "../member";
import { sprintStats } from "../sprint-stats";
import { toolByName, type ToolCall } from "./tools";
import { catchUp, releaseNotes, retro, statusUpdate } from "./drafts";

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
  const user =
    workspace.users.find((item) => item.handle.toLowerCase() === value) ??
    workspace.users.find((item) => item.name.toLowerCase() === value) ??
    workspace.users.find((item) => item.name.toLowerCase().split(" ")[0] === value) ??
    workspace.users.find((item) => item.name.toLowerCase().startsWith(value));
  if (!user) throw new Error(`I don't know anyone called ${raw}.`);
  return user.id;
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
  for (const call of calls) {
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
      const today = new Date().toISOString().slice(0, 10);
      const done = new Set(workspace.workflow.statuses.filter((item) => item.category === "done").map((item) => item.id));
      const statusId = a.status ? status(workspace, a.status) : undefined;
      const assignee = a.assignee !== undefined ? person(workspace, meId, a.assignee) : undefined;
      const text = typeof a.text === "string" ? a.text.toLowerCase() : "";
      const found = workspace.issues
        .filter((issue) => !issue.archived)
        .filter((issue) => statusId === undefined || issue.statusId === statusId)
        .filter((issue) => assignee === undefined || issue.assigneeId === assignee)
        .filter((issue) => !a.priority || issue.priority === a.priority)
        .filter((issue) => !a.type || issue.type === a.type)
        .filter((issue) => !a.overdue || (issue.dueOn && issue.dueOn < today && !done.has(issue.statusId)))
        .filter((issue) => !text || `${issue.summary} ${issue.description} ${issue.labels.join(" ")}`.toLowerCase().includes(text))
        .filter((issue) => statusId !== undefined || a.overdue || !done.has(issue.statusId) || assignee === undefined)
        .slice(0, 15);
      if (found.length === 0) return "Nothing matches.";
      return `Found ${found.length}:\n${found.map((issue) => issueLine(workspace, issue)).join("\n")}`;
    }

    case "summarize": {
      const scope = a.scope ?? "sprint";
      const done = new Set(workspace.workflow.statuses.filter((item) => item.category === "done").map((item) => item.id));
      if (scope === "mine") {
        const mine = workspace.issues.filter((issue) => issue.assigneeId === meId && !issue.archived && !done.has(issue.statusId));
        if (!mine.length) return "Nothing is assigned to you right now.";
        return `You have ${mine.length} open:\n${mine.map((issue) => issueLine(workspace, issue)).join("\n")}`;
      }
      if (scope === "project") {
        const live = workspace.issues.filter((issue) => !issue.archived);
        const open = live.filter((issue) => !done.has(issue.statusId));
        const bugs = open.filter((issue) => issue.type === "bug").length;
        return `${workspace.project.name} has ${live.length} issues: ${open.length} open (${bugs} bugs) and ${live.length - open.length} done. ${workspace.sprint ? `${workspace.sprint.name} is running.` : "No sprint is running."}`;
      }
      if (!workspace.sprint) return "No sprint is running. Ask me to plan one.";
      const stats = sprintStats(workspace);
      const columns = boardColumns(workspace);
      const lines = columns.map((column) => `- **${column.status.name}**: ${column.issues.map((issue) => issue.key).join(", ") || "nothing"}`);
      const pace = stats.elapsed !== null && stats.progress + 0.1 < stats.elapsed ? " It's behind the ideal pace." : stats.elapsed !== null ? " It's on pace." : "";
      return `**${workspace.sprint.name}**: ${Math.round(stats.progress * 100)}% of points done (${stats.donePoints}/${stats.points}), ${stats.daysLeft} days left.${pace}\n${lines.join("\n")}`;
    }

    case "create_issue": {
      const summary = String(a.summary ?? "").trim().slice(0, 255);
      if (!summary) throw new Error("What should the issue say?");
      const parent = a.parent ? findIssue(workspace, String(a.parent)) : null;
      const sprint = sprintId(workspace, a.sprint);
      const { key } = await io.commit(slug, {
        type: "issue.create",
        via: "with the assistant",
        fields: {
          summary,
          type: types.includes(String(a.type)) ? (a.type as Issue["type"]) : "task",
          description: typeof a.description === "string" ? a.description : "",
          ...(status(workspace, a.status) ? { statusId: status(workspace, a.status) } : {}),
          priority: priorities.includes(String(a.priority)) ? (a.priority as Issue["priority"]) : "medium",
          assigneeId: person(workspace, meId, a.assignee) ?? null,
          parentId: parent?.id ?? null,
          sprintId: sprint === undefined ? null : sprint,
          storyPoints: Number.isInteger(a.points) ? Math.max(0, Math.min(100, a.points as number)) : null,
          dueOn: typeof a.due === "string" && /^\d{4}-\d{2}-\d{2}$/.test(a.due) ? a.due : null,
          labels: list(a.labels),
        },
      });
      return `Created **${key}** “${summary}”.`;
    }

    case "update_issues": {
      const keys = list(a.keys);
      if (!keys.length) throw new Error("Which issues?");
      const changes: Change[] = keys.map((key) => {
        const issue = findIssue(workspace, key);
        const fields: Partial<IssueFields> = {};
        const statusIdValue = status(workspace, a.status);
        if (statusIdValue) fields.statusId = statusIdValue;
        if (a.priority && priorities.includes(String(a.priority))) fields.priority = a.priority as Issue["priority"];
        if (a.type && types.includes(String(a.type))) fields.type = a.type as Issue["type"];
        const assignee = person(workspace, meId, a.assignee);
        if (assignee !== undefined) fields.assigneeId = assignee;
        if (Number.isInteger(a.points)) fields.storyPoints = Math.max(0, Math.min(100, a.points as number));
        if (typeof a.due === "string") fields.dueOn = /^\d{4}-\d{2}-\d{2}$/.test(a.due) ? a.due : null;
        const sprint = sprintId(workspace, a.sprint);
        if (sprint !== undefined) fields.sprintId = sprint;
        if (typeof a.summary === "string" && a.summary.trim()) fields.summary = a.summary.trim().slice(0, 255);
        const add = list(a.add_labels);
        const remove = new Set(list(a.remove_labels).map((label) => label.toLowerCase()));
        if (add.length || remove.size) fields.labels = [...issue.labels.filter((label) => !remove.has(label.toLowerCase())), ...add];
        return { type: "issue.update", issueIds: [issue.id], fields, via: request ? `the assistant: “${request.slice(0, 200)}”` : "the assistant" };
      });
      await io.commitAll(slug, changes);
      return `Updated ${keys.map((key) => `**${findIssue(workspace, key).key}**`).join(", ")}.`;
    }

    case "comment": {
      const issue = findIssue(workspace, String(a.key ?? ""));
      const text = String(a.text ?? "").trim();
      if (!text) throw new Error("What should the comment say?");
      await io.commit(slug, { type: "comment.add", target: "issue", targetId: issue.id, body: text });
      return `Commented on **${issue.key}**.`;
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
      const next = (workspace.sprints ?? []).filter((item) => item.state === "future").sort((x, y) => x.startsOn.localeCompare(y.startsOn))[0];
      if (!next) throw new Error("There's no planned sprint to start.");
      await io.commit(slug, { type: "sprint.start", sprintId: next.id });
      return `Started **${next.name}**.`;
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
      const draft = a.kind === "release_notes" ? releaseNotes(workspace, a.release) : a.kind === "status_update" ? statusUpdate(workspace) : retro(workspace, a.sprint);
      const created = await io.commit(slug, { type: "page.create", title: draft.title, body: draft.body, parentId: null, icon: a.kind === "release_notes" ? "🚀" : a.kind === "status_update" ? "📣" : "🔁" });
      return `Drafted [${draft.title}](/w/${slug}/pages/${created.slug}) from the project's data. Have a read and fill in the blanks.`;
    }

    case "catch_up":
      return catchUp(workspace, a.key, Number.isInteger(a.days) ? Math.max(1, Math.min(60, a.days as number)) : 7);

    case "archive_issues": {
      const issues = list(a.keys).map((key) => findIssue(workspace, key));
      await io.commit(slug, { type: "issue.archive", issueIds: issues.map((issue) => issue.id), archived: true });
      return `Archived ${issues.map((issue) => `**${issue.key}**`).join(", ")}.`;
    }
  }
  throw new Error(`I can't do ${call.tool} yet.`);
}

/** A compact description of the workspace for a model's system prompt. */
export function contextFor(workspace: Workspace, meId: string | null, currentKey: string | null): string {
  const statuses = [...workspace.workflow.statuses].sort((x, y) => x.position - y.position);
  const name = (id: string | null) => (id ? workspace.users.find((user) => user.id === id)?.handle ?? "?" : "-");
  const issues = workspace.issues
    .filter((issue) => !issue.archived)
    .slice(0, 150)
    .map((issue) => `${issue.key} | ${issue.summary} | ${statuses.find((item) => item.id === issue.statusId)?.name} | ${issue.priority} | @${name(issue.assigneeId)} | ${issue.storyPoints ?? "-"}pts | ${typeLabel[issue.type]}${issue.sprintId === workspace.sprint?.id ? " | current sprint" : ""}`);
  return [
    `Project: ${workspace.project.name} (key ${workspace.project.key}). Today: ${new Date().toISOString().slice(0, 10)}.`,
    `You are helping @${name(meId)}.${currentKey ? ` The open issue is ${currentKey}.` : ""}`,
    `Statuses: ${statuses.map((item) => item.name).join(", ")}.`,
    `People: ${workspace.users.map((user) => `@${user.handle} (${user.name})`).join(", ")}.`,
    `Sprints: ${(workspace.sprints ?? []).map((sprint) => `${sprint.name} [${sprint.state}]`).join(", ") || "none"}.`,
    `Issues (key | summary | status | priority | assignee | points | type):`,
    ...issues,
  ].join("\n");
}

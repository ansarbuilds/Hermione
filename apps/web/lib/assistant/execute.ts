import "server-only";
import { randomUUID } from "node:crypto";
import { boardColumns, can, formatIssueKey, type Issue, type Workspace } from "@hermione/domain";
import { event, withChanges } from "@/lib/activity";
import { formatDay, priorityLabel, typeLabel } from "@/lib/format";
import { mutateWorkspace, readWorkspace } from "@/lib/local-store";
import { sprintStats } from "@/lib/sprint";
import { currentMember } from "@/lib/workspace";
import { toolByName, type ToolCall } from "./tools";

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

/** Run tool calls against a workspace. UI calls are handed back for the window to apply. */
export async function execute(slug: string, calls: ToolCall[], confirmed = false): Promise<Execution> {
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
      const text = await step(slug, call);
      result.steps.push({ tool: call.tool, ok: true, text });
      if (spec.kind === "write") result.changes += 1;
    } catch (error) {
      result.steps.push({ tool: call.tool, ok: false, text: error instanceof Error ? error.message : "That didn't work." });
    }
  }
  return result;
}

async function step(slug: string, call: ToolCall): Promise<string> {
  const workspace = await readWorkspace(slug);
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
      allowed("issue.create");
      const summary = String(a.summary ?? "").trim().slice(0, 255);
      if (!summary) throw new Error("What should the issue say?");
      let key = "";
      await mutateWorkspace(slug, (draft) => {
        const number = Math.max(0, ...draft.issues.map((issue) => issue.number)) + 1;
        const now = new Date().toISOString();
        key = formatIssueKey(draft.project.key, number);
        const statuses = [...draft.workflow.statuses].sort((x, y) => x.position - y.position);
        const parent = a.parent ? findIssue(draft, String(a.parent)) : null;
        const sprint = sprintId(draft, a.sprint);
        draft.issues.push({
          id: randomUUID(),
          number,
          key,
          type: types.includes(String(a.type)) ? (a.type as Issue["type"]) : "task",
          summary,
          description: typeof a.description === "string" ? a.description : "",
          statusId: status(draft, a.status) ?? statuses[0]!.id,
          priority: priorities.includes(String(a.priority)) ? (a.priority as Issue["priority"]) : "medium",
          reporterId: meId,
          assigneeId: person(draft, meId, a.assignee) ?? null,
          parentId: parent?.id ?? null,
          sprintId: sprint === undefined ? null : sprint,
          storyPoints: Number.isInteger(a.points) ? Math.max(0, Math.min(100, a.points as number)) : null,
          rank: Math.max(0, ...draft.issues.map((issue) => issue.rank)) + 10,
          dueOn: typeof a.due === "string" && /^\d{4}-\d{2}-\d{2}$/.test(a.due) ? a.due : null,
          labels: list(a.labels).map((label) => label.trim()).filter(Boolean),
          comments: [],
          createdAt: now,
          updatedAt: now,
          activity: [event(meId, "created", "with the assistant")],
          watcherIds: [meId],
        });
      });
      return `Created **${key}** “${summary}”.`;
    }

    case "update_issues": {
      const keys = list(a.keys);
      if (!keys.length) throw new Error("Which issues?");
      allowed(a.status && Object.keys(a).length === 2 ? "issue.transition" : "issue.edit");
      const changed: string[] = [];
      await mutateWorkspace(slug, (draft) => {
        for (const key of keys) {
          const issue = findIssue(draft, key);
          const next: Issue = { ...issue };
          const statusIdValue = status(draft, a.status);
          if (statusIdValue) next.statusId = statusIdValue;
          if (a.priority && priorities.includes(String(a.priority))) next.priority = a.priority as Issue["priority"];
          if (a.type && types.includes(String(a.type))) next.type = a.type as Issue["type"];
          const assignee = person(draft, meId, a.assignee);
          if (assignee !== undefined) next.assigneeId = assignee;
          if (Number.isInteger(a.points)) next.storyPoints = Math.max(0, Math.min(100, a.points as number));
          if (typeof a.due === "string") next.dueOn = /^\d{4}-\d{2}-\d{2}$/.test(a.due) ? a.due : null;
          const sprint = sprintId(draft, a.sprint);
          if (sprint !== undefined) next.sprintId = sprint;
          if (typeof a.summary === "string" && a.summary.trim()) next.summary = a.summary.trim().slice(0, 255);
          const add = list(a.add_labels);
          const remove = new Set(list(a.remove_labels).map((label) => label.toLowerCase()));
          if (add.length || remove.size) {
            const labels = next.labels.filter((label) => !remove.has(label.toLowerCase()));
            for (const label of add) if (!labels.some((item) => item.toLowerCase() === label.toLowerCase())) labels.push(label);
            next.labels = labels;
          }
          const index = draft.issues.findIndex((item) => item.id === issue.id);
          draft.issues[index] = withChanges(draft, issue, next, meId);
          changed.push(issue.key);
        }
      });
      return `Updated ${changed.map((key) => `**${key}**`).join(", ")}.`;
    }

    case "comment": {
      allowed("issue.comment");
      const issue = findIssue(workspace, String(a.key ?? ""));
      const text = String(a.text ?? "").trim();
      if (!text) throw new Error("What should the comment say?");
      await mutateWorkspace(slug, (draft) => {
        const target = findIssue(draft, issue.key);
        target.comments.push({ id: randomUUID(), authorId: meId, body: text, createdAt: new Date().toISOString() });
        target.activity = [...(target.activity ?? []), event(meId, "comment")];
      });
      return `Commented on **${issue.key}**.`;
    }

    case "create_sprint": {
      allowed("board.manage");
      const sprints = workspace.sprints ?? [];
      const last = sprints.map((sprint) => sprint.endsOn).sort().pop();
      const start = last ? new Date(Date.parse(`${last}T00:00:00Z`) + 86400000) : new Date();
      const weeks = Number.isInteger(a.weeks) ? Math.max(1, Math.min(6, a.weeks as number)) : 2;
      const end = new Date(start.getTime() + (weeks * 7 - 1) * 86400000);
      const name = typeof a.name === "string" && a.name.trim() ? a.name.trim().slice(0, 80) : `Sprint ${sprints.length + 1}`;
      await mutateWorkspace(slug, (draft) => {
        draft.sprints = [
          ...(draft.sprints ?? []),
          { id: randomUUID(), name, goal: typeof a.goal === "string" ? a.goal.slice(0, 400) : "", state: "future", startsOn: start.toISOString().slice(0, 10), endsOn: end.toISOString().slice(0, 10) },
        ];
      });
      return `Planned **${name}**, ${formatDay(start.toISOString())} – ${formatDay(end.toISOString())}.`;
    }

    case "plan_sprint": {
      allowed("issue.edit");
      let target: string | null | undefined;
      try {
        target = sprintId(workspace, a.sprint ?? "next");
      } catch {
        if ((a.sprint ?? "next") !== "next") throw new Error("That sprint doesn't exist.");
        await step(slug, { tool: "create_sprint", args: {} });
        target = sprintId((await readWorkspace(slug))!, "next");
      }
      const fresh = (await readWorkspace(slug))!;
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
          .sort((x, y) => priorities.indexOf(x.priority) - priorities.indexOf(y.priority) || x.rank - y.rank);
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
      await mutateWorkspace(slug, (draft) => {
        for (const issue of picked) {
          const index = draft.issues.findIndex((item) => item.id === issue.id);
          draft.issues[index] = withChanges(draft, draft.issues[index]!, { ...draft.issues[index]!, sprintId: sprint.id }, meId);
        }
      });
      const points = picked.reduce((sum, issue) => sum + (issue.storyPoints ?? 0), 0);
      return `Planned ${picked.length} issues (${points} pts) into **${sprint.name}**: ${picked.map((issue) => issue.key).join(", ")}.`;
    }

    case "start_sprint": {
      allowed("board.manage");
      if (workspace.sprint) throw new Error(`${workspace.sprint.name} is still running. Complete it first.`);
      const next = (workspace.sprints ?? []).filter((item) => item.state === "future").sort((x, y) => x.startsOn.localeCompare(y.startsOn))[0];
      if (!next) throw new Error("There's no planned sprint to start.");
      await mutateWorkspace(slug, (draft) => {
        const sprint = draft.sprints!.find((item) => item.id === next.id)!;
        sprint.state = "active";
      });
      return `Started **${next.name}**.`;
    }

    case "complete_sprint": {
      allowed("board.manage");
      const active = workspace.sprint;
      if (!active) throw new Error("No sprint is running.");
      const { completeSprint } = await import("@/app/w/[workspace]/sprints/actions");
      const future = (workspace.sprints ?? []).filter((item) => item.state === "future").sort((x, y) => x.startsOn.localeCompare(y.startsOn))[0];
      const outcome = await completeSprint(slug, active.id, a.unfinished === "next" ? future?.id ?? "new" : "backlog");
      if (!outcome.ok) throw new Error(outcome.error);
      return `Completed **${active.name}**. Unfinished work went to ${a.unfinished === "next" ? "the next sprint" : "the backlog"}.`;
    }

    case "create_page": {
      allowed("page.create");
      const title = String(a.title ?? "").trim().slice(0, 200) || "Untitled";
      const parent = typeof a.parent === "string" ? workspace.pages.find((page) => page.title.toLowerCase() === a.parent!.toString().toLowerCase()) : undefined;
      let slugText = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "page";
      while (workspace.pages.some((page) => page.slug === slugText)) slugText = `${slugText}-2`;
      await mutateWorkspace(slug, (draft) => {
        draft.pages.push({
          id: randomUUID(),
          title,
          slug: slugText,
          parentId: parent?.id ?? null,
          body: typeof a.body === "string" ? a.body : `## Summary\n\n\n## Details\n\n`,
          status: "current",
          position: draft.pages.filter((page) => page.parentId === (parent?.id ?? null)).length,
          authorId: meId,
          updatedAt: new Date().toISOString(),
          comments: [],
          icon: "📝",
        });
      });
      return `Created the page [${title}](/w/${slug}/pages/${slugText}).`;
    }

    case "archive_issues": {
      allowed("issue.edit");
      const keys = list(a.keys).map((key) => findIssue(workspace, key).key);
      await mutateWorkspace(slug, (draft) => {
        for (const key of keys) {
          const issue = findIssue(draft, key);
          issue.archived = true;
          issue.activity = [...(issue.activity ?? []), event(meId, "archived")];
        }
      });
      return `Archived ${keys.map((key) => `**${key}**`).join(", ")}.`;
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

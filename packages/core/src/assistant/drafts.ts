import type { Issue, Sprint, Workspace } from "@hermione/domain";
import { formatDay, priorityLabel } from "../format";

/**
 * Drafts from real data (D9) and "catch me up" summaries (D10). Plain
 * functions of a workspace and today, so the built-in engine and a model's
 * tool calls give the same text, and tests can pin it.
 */

const DAY = 86_400_000;

function doneIds(workspace: Workspace) {
  return new Set(workspace.workflow.statuses.filter((status) => status.category === "done").map((status) => status.id));
}

const who = (workspace: Workspace, id: string | null | undefined) => (id ? (workspace.users.find((user) => user.id === id)?.name ?? "Someone") : "nobody");
const line = (issue: Issue, extra = "") => `- **${issue.key}** ${issue.summary}${extra}`;
const points = (issues: Issue[]) => issues.reduce((sum, issue) => sum + (issue.storyPoints ?? 0), 0);

/** When an issue last reached a done status, from its activity. */
function doneAt(workspace: Workspace, issue: Issue): string | null {
  const done = new Set(workspace.workflow.statuses.filter((status) => status.category === "done").map((status) => status.name));
  const entry = [...(issue.activity ?? [])].reverse().find((item) => item.field === "statusId" && item.to && done.has(item.to));
  return entry?.at ?? null;
}

function pickSprint(workspace: Workspace, name: unknown): Sprint | null {
  const sprints = workspace.sprints ?? [];
  if (typeof name === "string" && name.trim() && !["current", "active", "last"].includes(name.toLowerCase())) {
    return sprints.find((sprint) => sprint.name.toLowerCase() === name.toLowerCase()) ?? null;
  }
  if (name === "current" || name === "active") return workspace.sprint;
  // A retro is usually for the sprint that just ended; else the running one.
  const closed = sprints.filter((sprint) => sprint.state === "closed").sort((a, b) => (b.completedAt ?? b.endsOn).localeCompare(a.completedAt ?? a.endsOn));
  return closed[0] ?? workspace.sprint;
}

export function retro(workspace: Workspace, sprintName?: unknown): { title: string; body: string } {
  const sprint = pickSprint(workspace, sprintName);
  if (!sprint) throw new Error("There's no sprint to look back on yet.");
  const done = doneIds(workspace);
  const byId = new Map(workspace.issues.map((issue) => [issue.id, issue]));
  const finished = sprint.report ? sprint.report.completedIssueIds.map((id) => byId.get(id)).filter((issue): issue is Issue => Boolean(issue)) : workspace.issues.filter((issue) => issue.sprintId === sprint.id && done.has(issue.statusId));
  const carried = sprint.report ? sprint.report.carriedIssueIds.map((id) => byId.get(id)).filter((issue): issue is Issue => Boolean(issue)) : workspace.issues.filter((issue) => issue.sprintId === sprint.id && !done.has(issue.statusId) && !issue.archived);
  const committed = sprint.report?.committedPoints ?? points([...finished, ...carried]);
  const completed = sprint.report?.completedPoints ?? points(finished);
  const bugs = finished.filter((issue) => issue.type === "bug").length;
  const body = [
    `**${formatDay(sprint.startsOn)} – ${formatDay(sprint.endsOn)}**${sprint.goal ? ` · Goal: ${sprint.goal}` : ""}`,
    "",
    "## Numbers",
    "",
    `- ${completed} of ${committed} points done (${committed ? Math.round((completed / committed) * 100) : 0}%)`,
    `- ${finished.length} issues finished${bugs ? `, ${bugs} of them bugs` : ""}; ${carried.length} carried over`,
    "",
    "## What we finished",
    "",
    ...(finished.length ? finished.map((issue) => line(issue, issue.assigneeId ? ` (${who(workspace, issue.assigneeId)})` : "")) : ["- Nothing was finished."]),
    "",
    "## What carried over",
    "",
    ...(carried.length ? carried.map((issue) => line(issue)) : ["- Nothing: everything planned got done."]),
    "",
    "## What went well",
    "",
    "- ",
    "",
    "## What to change",
    "",
    "- ",
    "",
    "## Actions",
    "",
    "- [ ] ",
  ].join("\n");
  return { title: `${sprint.name} retro`, body };
}

export function releaseNotes(workspace: Workspace, releaseName?: unknown): { title: string; body: string } {
  const releases = workspace.releases ?? [];
  const release =
    (typeof releaseName === "string" && releaseName.trim() ? releases.find((item) => item.name.toLowerCase() === releaseName.toLowerCase()) : undefined) ??
    releases.filter((item) => !item.released).sort((a, b) => (a.releaseOn ?? "9999").localeCompare(b.releaseOn ?? "9999"))[0] ??
    [...releases].sort((a, b) => (b.releaseOn ?? "").localeCompare(a.releaseOn ?? ""))[0];
  if (!release) throw new Error("There are no releases yet. Add one on the Releases page.");
  const done = doneIds(workspace);
  const shipped = workspace.issues.filter((issue) => issue.releaseId === release.id && !issue.archived);
  const inIt = shipped.filter((issue) => done.has(issue.statusId));
  const open = shipped.filter((issue) => !done.has(issue.statusId));
  const group = (title: string, items: Issue[]) => (items.length ? [`## ${title}`, "", ...items.map((issue) => line(issue)), ""] : []);
  const body = [
    release.releaseOn ? `**${release.released ? "Released" : "Planned for"} ${formatDay(release.releaseOn)}**` : "",
    release.description ? `\n${release.description}` : "",
    "",
    ...group("New", inIt.filter((issue) => issue.type === "story" || issue.type === "epic")),
    ...group("Fixed", inIt.filter((issue) => issue.type === "bug")),
    ...group("Improved", inIt.filter((issue) => issue.type === "task" || issue.type === "subtask")),
    ...(inIt.length ? [] : ["Nothing in this release is done yet.", ""]),
    ...(open.length ? [`*Still open, not in these notes: ${open.map((issue) => issue.key).join(", ")}.*`] : []),
  ].join("\n");
  return { title: `${release.name} release notes`, body: body.trim() + "\n" };
}

export function statusUpdate(workspace: Workspace, today = new Date()): { title: string; body: string } {
  const done = doneIds(workspace);
  const since = new Date(today.getTime() - 7 * DAY).toISOString();
  const day = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  const live = workspace.issues.filter((issue) => !issue.archived);
  const finished = live.filter((issue) => done.has(issue.statusId) && (doneAt(workspace, issue) ?? "") >= since);
  const inProgress = live.filter((issue) => workspace.workflow.statuses.find((status) => status.id === issue.statusId)?.category === "in_progress");
  const blocked = live.filter((issue) => !done.has(issue.statusId) && (issue.links ?? []).some((link) => link.type === "is_blocked_by" && !done.has(live.find((other) => other.id === link.issueId)?.statusId ?? "")));
  const overdue = live.filter((issue) => issue.dueOn && issue.dueOn < day && !done.has(issue.statusId));
  const sprint = workspace.sprint;
  const sprintLine = sprint
    ? (() => {
        const planned = live.filter((issue) => issue.sprintId === sprint.id);
        const total = points(planned);
        const got = points(planned.filter((issue) => done.has(issue.statusId)));
        const left = Math.max(0, Math.ceil((Date.parse(`${sprint.endsOn}T23:59:59Z`) - today.getTime()) / DAY));
        return `**${sprint.name}**: ${got} of ${total} points done, ${left} days left.`;
      })()
    : "No sprint is running.";
  const section = (title: string, items: Issue[], empty: string, extra?: (issue: Issue) => string) => [`## ${title}`, "", ...(items.length ? items.slice(0, 12).map((issue) => line(issue, extra ? extra(issue) : "")) : [`- ${empty}`]), ""];
  const body = [
    sprintLine,
    "",
    ...section("Done this week", finished, "Nothing finished this week."),
    ...section("In progress", inProgress, "Nothing in progress.", (issue) => (issue.assigneeId ? ` (${who(workspace, issue.assigneeId)})` : "")),
    ...section("Blocked", blocked, "Nothing is blocked."),
    ...section("Overdue", overdue, "Nothing is overdue.", (issue) => ` (due ${formatDay(issue.dueOn!)})`),
  ].join("\n");
  return { title: `Status update, ${formatDay(day)}`, body };
}

/** What happened on one issue, or in the whole project, over the last `days`. */
export function catchUp(workspace: Workspace, key: unknown, days = 7, today = new Date()): string {
  const since = new Date(today.getTime() - days * DAY).toISOString();
  const span = days === 1 ? "since yesterday" : `in the last ${days} days`;
  if (typeof key === "string" && key.trim()) {
    const issue = workspace.issues.find((item) => item.key.toUpperCase() === key.toUpperCase());
    if (!issue) throw new Error(`There's no ${key}.`);
    const status = workspace.workflow.statuses.find((item) => item.id === issue.statusId)?.name ?? "";
    const changes = (issue.activity ?? []).filter((entry) => entry.at >= since && entry.field !== "comment");
    const comments = issue.comments.filter((comment) => comment.createdAt >= since);
    const lines = [`**${issue.key}** ${issue.summary}: now ${status}, ${priorityLabel[issue.priority]}, ${issue.assigneeId ? `with ${who(workspace, issue.assigneeId)}` : "unassigned"}${issue.dueOn ? `, due ${formatDay(issue.dueOn)}` : ""}.`];
    if (!changes.length && !comments.length) {
      lines.push(`Nothing changed ${span}.`);
      return lines.join("\n");
    }
    for (const entry of changes.slice(-6)) {
      lines.push(entry.field === "created" ? `- ${who(workspace, entry.actorId)} created it.` : `- ${who(workspace, entry.actorId)} changed ${entry.field.replace(/Id$/, "").replace(/On$/, " date")}${entry.to ? ` to ${entry.to}` : ""}.`);
    }
    if (comments.length) {
      lines.push(`${comments.length} new comment${comments.length === 1 ? "" : "s"}:`);
      for (const comment of comments.slice(-4)) lines.push(`- ${who(workspace, comment.authorId)}: “${comment.body.replace(/\s+/g, " ").slice(0, 140)}”`);
    }
    return lines.join("\n");
  }
  const done = doneIds(workspace);
  const live = workspace.issues.filter((issue) => !issue.archived);
  const created = live.filter((issue) => issue.createdAt >= since);
  const finished = live.filter((issue) => done.has(issue.statusId) && (doneAt(workspace, issue) ?? "") >= since);
  const talked = live.map((issue) => ({ issue, count: issue.comments.filter((comment) => comment.createdAt >= since).length })).filter((item) => item.count > 0).sort((a, b) => b.count - a.count);
  const bugs = created.filter((issue) => issue.type === "bug");
  const lines = [`${span[0]!.toUpperCase()}${span.slice(1)} in ${workspace.project.name}: ${finished.length} finished, ${created.length} new${bugs.length ? ` (${bugs.length} bugs)` : ""}, comments on ${talked.length} issue${talked.length === 1 ? "" : "s"}.`];
  if (finished.length) lines.push(`Finished: ${finished.slice(0, 8).map((issue) => issue.key).join(", ")}${finished.length > 8 ? "…" : ""}.`);
  if (bugs.length) lines.push(`New bugs: ${bugs.slice(0, 6).map((issue) => `${issue.key} ${issue.summary}`).join("; ")}.`);
  if (talked.length) lines.push(`Most discussed: ${talked.slice(0, 3).map((item) => `${item.issue.key} (${item.count})`).join(", ")}.`);
  return lines.join("\n");
}

/** A spec page for one issue, from what the issue already says (its description, subtasks and links), with the rest to fill in. */
export function spec(workspace: Workspace, issue: Issue): { title: string; body: string } {
  const children = workspace.issues.filter((item) => item.parentId === issue.id && !item.archived);
  const linked = (issue.links ?? []).map((link) => workspace.issues.find((item) => item.id === link.issueId)).filter((item): item is Issue => Boolean(item));
  const body = [
    `> Spec for **${issue.key}** ${issue.summary} · ${priorityLabel[issue.priority]} priority · owner ${who(workspace, issue.assigneeId)}`,
    "## Problem",
    issue.description.trim() || "_What's wrong, or what's missing, and who it affects._",
    "## Goals",
    "- ",
    "## Not in scope",
    "- ",
    "## Proposal",
    "_How it will work._",
    "## Work",
    children.length ? children.map((child) => line(child)).join("\n") : "_Break it down: one line per piece of work._",
    ...(linked.length ? ["## Related", linked.map((item) => line(item)).join("\n")] : []),
    "## Acceptance criteria",
    "- [ ] ",
    "## Open questions",
    "- ",
  ].join("\n\n");
  return { title: `${issue.key} spec: ${issue.summary}`.slice(0, 200), body: `${body}\n` };
}

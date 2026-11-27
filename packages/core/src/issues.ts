import { compareRank, firstRank, formatIssueKey, lastRank, rankBetween, topRank, type Attachment, type Comment, type Issue, type IssueType, type LinkType, type Priority, type Workspace } from "@hermione/domain";
import { event, withChanges } from "./activity";
import { CoreError, type Ctx, invalid } from "./context";
import { issueTypes, parseDuration, priorities } from "./format";

const byRank = (a: Issue, b: Issue) => compareRank(a.rank, b.rank) || (a.id < b.id ? -1 : 1);

export type EditableField =
  | "summary"
  | "type"
  | "priority"
  | "statusId"
  | "assigneeId"
  | "sprintId"
  | "parentId"
  | "storyPoints"
  | "dueOn"
  | "labels"
  | "releaseId"
  | "estimateMinutes"
  | "description";

/** Fields a person sets when creating or editing an issue. */
export type IssueFields = {
  summary: string;
  description: string;
  type: IssueType;
  priority: Priority;
  statusId: string;
  assigneeId: string | null;
  parentId: string | null;
  sprintId: string | null;
  storyPoints: number | null;
  dueOn: string | null;
  labels: string[];
  releaseId: string | null;
  estimateMinutes: number | null;
  startOn: string | null;
};

export function findIssue(workspace: Workspace, issueId: string): [number, Issue] {
  const index = workspace.issues.findIndex((issue) => issue.id === issueId);
  if (index < 0) throw new CoreError("That issue no longer exists.", "not_found");
  return [index, workspace.issues[index]!];
}

const firstStatus = (workspace: Workspace, category?: "todo" | "done") =>
  [...workspace.workflow.statuses].sort((a, b) => a.position - b.position).find((status) => !category || status.category === category);

/** Labels as typed, without blanks or repeats that differ only in case. */
export function cleanLabels(labels: string[]): string[] {
  const seen = new Set<string>();
  return labels
    .map((label) => label.trim())
    .filter((label) => {
      const folded = label.toLowerCase();
      if (!label || seen.has(folded)) return false;
      seen.add(folded);
      return true;
    });
}

/** Check fields against the workspace. Throws a readable error for the first problem. */
export function validateFields(workspace: Workspace, fields: Partial<IssueFields>, issueId: string | null): Partial<IssueFields> {
  const out: Partial<IssueFields> = { ...fields };
  if (fields.summary !== undefined) {
    const summary = fields.summary.trim();
    if (!summary) invalid("Add a summary.");
    if (summary.length > 255) invalid("Keep the summary under 255 characters.");
    out.summary = summary;
  }
  if (fields.type !== undefined && !issueTypes.includes(fields.type)) invalid("Pick a type.");
  if (fields.priority !== undefined && !priorities.includes(fields.priority)) invalid("Pick a priority.");
  if (fields.statusId !== undefined && !workspace.workflow.statuses.some((status) => status.id === fields.statusId)) invalid("Pick a status.");
  if (fields.assigneeId && !workspace.users.some((user) => user.id === fields.assigneeId)) invalid("Pick a person.");
  if (fields.parentId) {
    if (fields.parentId === issueId) invalid("An issue can't be its own parent.");
    if (!workspace.issues.some((issue) => issue.id === fields.parentId)) invalid("Pick a parent issue.");
  }
  if (fields.sprintId && !(workspace.sprints ?? []).some((sprint) => sprint.id === fields.sprintId && sprint.state !== "closed")) {
    invalid("Pick an open sprint or the backlog.");
  }
  if (fields.storyPoints !== undefined && fields.storyPoints !== null) {
    if (!Number.isInteger(fields.storyPoints) || fields.storyPoints < 0 || fields.storyPoints > 100) invalid("Story points must be a whole number from 0 to 100.");
  }
  for (const key of ["dueOn", "startOn"] as const) {
    if (fields[key] && !/^\d{4}-\d{2}-\d{2}$/.test(fields[key]!)) invalid("Use a valid date.");
  }
  if (fields.releaseId && !(workspace.releases ?? []).some((release) => release.id === fields.releaseId)) invalid("Pick a release.");
  if (fields.estimateMinutes !== undefined && fields.estimateMinutes !== null && !(fields.estimateMinutes > 0)) invalid("Write an estimate like 2h or 1h 30m.");
  if (fields.labels) out.labels = cleanLabels(fields.labels);
  return out;
}

/** Turn what was typed into one field (inline edit, bulk edit, assistant) into a typed value. */
export function parseField(field: EditableField, raw: string): Partial<IssueFields> {
  const value = raw.trim();
  switch (field) {
    case "summary":
      return { summary: value.slice(0, 255) };
    case "description":
      return { description: raw };
    case "type":
      return { type: value as IssueType };
    case "priority":
      return { priority: value as Priority };
    case "statusId":
      return { statusId: value };
    case "assigneeId":
      return { assigneeId: value || null };
    case "sprintId":
      return { sprintId: value || null };
    case "parentId":
      return { parentId: value || null };
    case "storyPoints": {
      if (!value) return { storyPoints: null };
      const n = Number(value);
      if (!Number.isInteger(n) || n < 0 || n > 100) invalid("Story points must be a whole number from 0 to 100.");
      return { storyPoints: n };
    }
    case "dueOn":
      return { dueOn: value || null };
    case "labels":
      return { labels: value.split(",") };
    case "releaseId":
      return { releaseId: value || null };
    case "estimateMinutes": {
      if (!value) return { estimateMinutes: null };
      const minutes = parseDuration(value);
      if (minutes === null) invalid("Write an estimate like 2h or 1h 30m.");
      return { estimateMinutes: minutes };
    }
  }
}

/** A rank that puts `issueId` before `beforeId` among `peers` (or last). Only this issue's rank changes. */
export function rankAmong(_workspace: Workspace, peers: Issue[], issueId: string, beforeId: string | null): string {
  const column = peers.filter((issue) => issue.id !== issueId).sort(byRank);
  const index = beforeId ? column.findIndex((issue) => issue.id === beforeId) : -1;
  const at = index < 0 ? column.length : index;
  return rankBetween(column[at - 1]?.rank, column[at]?.rank);
}

/** Peers on the board: same status and sprint, not archived. */
function columnPeers(workspace: Workspace, statusId: string, sprintId: string | null) {
  return workspace.issues.filter((issue) => issue.statusId === statusId && issue.sprintId === sprintId && !issue.archived);
}

export type CreateIssue = {
  fields: Partial<IssueFields> & { summary: string };
  /**
   * "board": into the active sprint, at the bottom of its column.
   * "end": bottom of the backlog. "top": top of the backlog (quick capture).
   */
  placement?: "board" | "end" | "top";
  /** Shown in the activity, like "quick capture". */
  via?: string;
  /** Captured quickly: lands in Triage when the project uses it (C1). */
  triage?: boolean;
};

export function createIssue(workspace: Workspace, input: CreateIssue, ctx: Ctx): Issue {
  const placement = input.placement ?? "end";
  const fields = validateFields(workspace, input.fields, null);
  const parent = fields.parentId ? findIssue(workspace, fields.parentId)[1] : null;
  const statusId = fields.statusId ?? firstStatus(workspace)?.id ?? invalid("This project has no statuses.");
  const sprintId =
    fields.sprintId !== undefined ? fields.sprintId : placement === "board" ? (workspace.sprint?.id ?? null) : placement === "top" ? null : (parent?.sprintId ?? null);
  // Issues in the Trash keep their numbers, so a restore never clashes.
  const number = Math.max(0, ...workspace.issues.map((issue) => issue.number), ...(workspace.trash ?? []).map((item) => item.issue?.number ?? 0)) + 1;
  const reporter = ctx.actorId;
  const issue: Issue = {
    id: ctx.id(),
    number,
    key: formatIssueKey(workspace.project.key, number),
    type: fields.type ?? (parent ? (parent.type === "epic" ? "story" : "subtask") : "task"),
    summary: fields.summary!,
    description: fields.description ?? "",
    statusId,
    priority: fields.priority ?? "medium",
    reporterId: reporter,
    assigneeId: fields.assigneeId ?? null,
    parentId: fields.parentId ?? null,
    sprintId,
    storyPoints: fields.storyPoints ?? null,
    rank: firstRank,
    dueOn: fields.dueOn ?? null,
    labels: fields.labels ?? [],
    comments: [],
    createdAt: ctx.now,
    updatedAt: ctx.now,
    activity: [event(ctx, "created", input.via ?? null)],
    watcherIds: [reporter, ...(fields.assigneeId && fields.assigneeId !== reporter ? [fields.assigneeId] : [])],
    ...(fields.releaseId ? { releaseId: fields.releaseId } : {}),
    ...(fields.estimateMinutes ? { estimateMinutes: fields.estimateMinutes } : {}),
    ...(fields.startOn ? { startOn: fields.startOn } : {}),
    ...(input.triage && workspace.project.triage ? { triage: true } : {}),
  };
  issue.rank =
    placement === "board"
      ? rankAmong(workspace, columnPeers(workspace, statusId, sprintId), issue.id, null)
      : placement === "top"
        ? rankBetween(null, topRank(workspace.issues.map((item) => item.rank)))
        : rankBetween(lastRank(workspace.issues.map((item) => item.rank)), null);
  workspace.issues.push(issue);
  return issue;
}

/** Change fields on several issues, recording activity. Assignees start watching. */
export function updateIssues(workspace: Workspace, issueIds: string[], fields: Partial<IssueFields>, ctx: Ctx, via?: string): Issue[] {
  return issueIds.map((issueId) => {
    const [index, issue] = findIssue(workspace, issueId);
    const valid = validateFields(workspace, fields, issueId);
    const next: Issue = { ...issue, ...(valid as Partial<Issue>) };
    if (valid.assigneeId && !(next.watcherIds ?? []).includes(valid.assigneeId)) next.watcherIds = [...(next.watcherIds ?? []), valid.assigneeId];
    workspace.issues[index] = withChanges(workspace, issue, next, ctx, via);
    return workspace.issues[index]!;
  });
}

/** Move a card to a column (status), before another card or at the bottom. */
export function moveIssue(workspace: Workspace, issueId: string, statusId: string, beforeId: string | null, ctx: Ctx): Issue {
  const [index] = findIssue(workspace, issueId);
  if (!workspace.workflow.statuses.some((status) => status.id === statusId)) invalid("Pick a status.");
  const rank = rankAmong(workspace, columnPeers(workspace, statusId, workspace.sprint?.id ?? null), issueId, beforeId);
  const before = workspace.issues[index]!;
  workspace.issues[index] = withChanges(workspace, before, { ...before, statusId, rank }, ctx);
  return workspace.issues[index]!;
}

/** Put `issueId` before `beforeId` within an ordered list of ids (the backlog as shown). */
export function rankIssue(workspace: Workspace, issueId: string, beforeId: string | null, scope: string[]) {
  const byId = new Map(workspace.issues.map((issue) => [issue.id, issue]));
  const mover = byId.get(issueId);
  if (!mover) throw new CoreError("That issue no longer exists.", "not_found");
  const order = scope.filter((id) => id !== issueId && byId.has(id));
  const at = beforeId ? order.indexOf(beforeId) : -1;
  const slot = at < 0 ? order.length : at;
  const shown = order.map((id) => byId.get(id)!);
  // The list as shown is in rank order (the usual case): only the moved issue changes.
  if (shown.every((issue, i) => i === 0 || compareRank(shown[i - 1]!.rank, issue.rank) <= 0)) {
    mover.rank = rankBetween(shown[slot - 1]?.rank, shown[slot]?.rank);
    return;
  }
  // Otherwise hand the scope's ranks out again in the order shown.
  order.splice(slot, 0, issueId);
  const ranks = order.map((id) => byId.get(id)!.rank).sort(compareRank);
  order.forEach((id, i) => {
    byId.get(id)!.rank = ranks[i]!;
  });
}

export function setArchived(workspace: Workspace, issueIds: string[], archived: boolean, ctx: Ctx) {
  for (const issueId of issueIds) {
    const [index, issue] = findIssue(workspace, issueId);
    workspace.issues[index] = { ...issue, archived, activity: [...(issue.activity ?? []), event(ctx, archived ? "archived" : "restored")] };
  }
}

/**
 * Triage decisions (C1): accept keeps the issue (and clears any snooze),
 * snooze hides it until a day (a week by default), decline archives it.
 */
export function triageIssues(workspace: Workspace, issueIds: string[], decision: "accept" | "snooze" | "decline", until: string | undefined, ctx: Ctx) {
  for (const issueId of issueIds) {
    const [index, issue] = findIssue(workspace, issueId);
    const { triage: _triage, snoozedUntil: _snoozed, ...rest } = issue;
    if (decision === "accept") workspace.issues[index] = { ...rest, activity: [...(issue.activity ?? []), event(ctx, "accepted")] };
    else if (decision === "decline") workspace.issues[index] = { ...rest, archived: true, activity: [...(issue.activity ?? []), event(ctx, "declined")] };
    else {
      const day = until && /^\d{4}-\d{2}-\d{2}$/.test(until) ? until : new Date(Date.parse(ctx.now) + 7 * 86_400_000).toISOString().slice(0, 10);
      workspace.issues[index] = { ...issue, triage: true, snoozedUntil: day, activity: [...(issue.activity ?? []), event(ctx, "snoozed", day)] };
    }
  }
}

/** Issues waiting in Triage today: not archived, not snoozed past today. */
export function triageQueue(workspace: Workspace, today = new Date().toISOString().slice(0, 10)): Issue[] {
  return workspace.issues.filter((issue) => issue.triage && !issue.archived && (!issue.snoozedUntil || issue.snoozedUntil <= today)).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** Delete issues for good. Returns the attachment ids whose files can be removed. */
export function deleteIssues(workspace: Workspace, issueIds: string[]): string[] {
  const ids = new Set(issueIds);
  const files = workspace.issues.filter((issue) => ids.has(issue.id)).flatMap((issue) => (issue.attachments ?? []).map((file) => file.id));
  workspace.issues = workspace.issues
    .filter((issue) => !ids.has(issue.id))
    .map((issue) => ({
      ...issue,
      parentId: issue.parentId && ids.has(issue.parentId) ? null : issue.parentId,
      links: (issue.links ?? []).filter((link) => !ids.has(link.issueId)),
    }));
  return files;
}

// ---------------------------------------------------------------- links

export const inverseLink: Record<LinkType, LinkType> = {
  blocks: "is_blocked_by",
  is_blocked_by: "blocks",
  relates: "relates",
  duplicates: "is_duplicated_by",
  is_duplicated_by: "duplicates",
};

export function addLink(workspace: Workspace, issueId: string, type: LinkType, otherId: string, ctx: Ctx) {
  if (!(type in inverseLink)) invalid("Pick a link type.");
  if (issueId === otherId) invalid("An issue can't link to itself.");
  const [a, issue] = findIssue(workspace, issueId);
  const [b, other] = findIssue(workspace, otherId);
  const has = (links: Issue["links"], t: LinkType, id: string) => (links ?? []).some((link) => link.type === t && link.issueId === id);
  if (!has(issue.links, type, otherId)) {
    workspace.issues[a] = {
      ...issue,
      links: [...(issue.links ?? []), { type, issueId: otherId }],
      activity: [...(issue.activity ?? []), event(ctx, "link", `${type.replaceAll("_", " ")} ${other.key}`)],
    };
  }
  if (!has(other.links, inverseLink[type], issueId)) {
    workspace.issues[b] = { ...other, links: [...(other.links ?? []), { type: inverseLink[type], issueId }] };
  }
}

export function removeLink(workspace: Workspace, issueId: string, type: LinkType, otherId: string) {
  for (const [from, to, t] of [
    [issueId, otherId, type],
    [otherId, issueId, inverseLink[type]],
  ] as const) {
    const issue = workspace.issues.find((item) => item.id === from);
    if (issue) issue.links = (issue.links ?? []).filter((link) => !(link.issueId === to && link.type === t));
  }
}

/** Tick a child issue done (first done status) or reopen it (first to-do status). */
export function setDone(workspace: Workspace, issueId: string, done: boolean, ctx: Ctx) {
  const target = firstStatus(workspace, done ? "done" : "todo");
  if (!target) return;
  const [index, issue] = findIssue(workspace, issueId);
  workspace.issues[index] = withChanges(workspace, issue, { ...issue, statusId: target.id }, ctx);
}

// ---------------------------------------------------------------- comments

export type CommentTarget = "issue" | "page";

function commentsOf(workspace: Workspace, target: CommentTarget, id: string): Comment[] {
  if (target === "issue") return findIssue(workspace, id)[1].comments;
  const page = workspace.pages.find((item) => item.id === id);
  if (!page) throw new CoreError("That page no longer exists.", "not_found");
  return page.comments;
}

export function addComment(workspace: Workspace, target: CommentTarget, id: string, body: string, anchor: string | null, ctx: Ctx): Comment {
  const text = body.trim();
  if (!text) invalid("Write something first.");
  const comment: Comment = { id: ctx.id(), authorId: ctx.actorId, body: text.slice(0, 10000), createdAt: ctx.now, anchor };
  if (target === "issue") {
    const [index, issue] = findIssue(workspace, id);
    workspace.issues[index] = {
      ...issue,
      comments: [...issue.comments, comment],
      watcherIds: [...new Set([...(issue.watcherIds ?? []), ctx.actorId])],
      activity: [...(issue.activity ?? []), event(ctx, "comment")],
      updatedAt: ctx.now,
    };
  } else {
    const page = workspace.pages.find((item) => item.id === id);
    if (!page) throw new CoreError("That page no longer exists.", "not_found");
    page.comments = [...page.comments, comment];
  }
  return comment;
}

export function editComment(workspace: Workspace, target: CommentTarget, id: string, commentId: string, body: string, ctx: Ctx) {
  const text = body.trim();
  if (!text) invalid("A comment can't be empty.");
  const comment = commentsOf(workspace, target, id).find((item) => item.id === commentId);
  if (!comment) throw new CoreError("That comment no longer exists.", "not_found");
  if (comment.authorId !== ctx.actorId) throw new CoreError("You can only edit your own comments.", "not_allowed");
  comment.body = text.slice(0, 10000);
  comment.editedAt = ctx.now;
}

/** The reactions anyone can add to a comment (C23). */
export const reactionEmoji = ["👍", "👎", "❤️", "🎉", "😄", "👀", "🚀"] as const;

export function toggleReaction(workspace: Workspace, target: CommentTarget, id: string, commentId: string, emoji: string, ctx: Ctx) {
  if (!(reactionEmoji as readonly string[]).includes(emoji)) invalid("That reaction isn't available.");
  const comment = commentsOf(workspace, target, id).find((item) => item.id === commentId);
  if (!comment) throw new CoreError("That comment no longer exists.", "not_found");
  const reactions = { ...(comment.reactions ?? {}) };
  const people = new Set(reactions[emoji] ?? []);
  if (people.has(ctx.actorId)) people.delete(ctx.actorId);
  else people.add(ctx.actorId);
  if (people.size) reactions[emoji] = [...people];
  else delete reactions[emoji];
  comment.reactions = Object.keys(reactions).length ? reactions : undefined;
  if (!comment.reactions) delete comment.reactions;
}

/** Vote for an issue, or take the vote back (C23). */
export function toggleVote(workspace: Workspace, issueId: string, ctx: Ctx) {
  const [, issue] = findIssue(workspace, issueId);
  const votes = new Set(issue.votes ?? []);
  if (votes.has(ctx.actorId)) votes.delete(ctx.actorId);
  else votes.add(ctx.actorId);
  if (votes.size) issue.votes = [...votes];
  else delete issue.votes;
}

export function deleteComment(workspace: Workspace, target: CommentTarget, id: string, commentId: string, ctx: Ctx) {
  const list = commentsOf(workspace, target, id);
  const comment = list.find((item) => item.id === commentId);
  if (!comment) return;
  if (comment.authorId !== ctx.actorId) throw new CoreError("You can only delete your own comments.", "not_allowed");
  list.splice(list.indexOf(comment), 1);
}

// ---------------------------------------------------------------- work log, files, watching

export function logWork(workspace: Workspace, issueId: string, spent: string, note: string, ctx: Ctx) {
  const minutes = parseDuration(spent);
  if (!minutes) invalid("Write the time like 45m, 2h or 1h 30m.");
  const [index, issue] = findIssue(workspace, issueId);
  workspace.issues[index] = {
    ...issue,
    worklogs: [...(issue.worklogs ?? []), { id: ctx.id(), authorId: ctx.actorId, minutes: minutes!, note: note.trim().slice(0, 500), loggedAt: ctx.now }],
    activity: [...(issue.activity ?? []), event(ctx, "worklog", spent.trim())],
  };
}

export function deleteWorklog(workspace: Workspace, issueId: string, worklogId: string) {
  const [, issue] = findIssue(workspace, issueId);
  issue.worklogs = (issue.worklogs ?? []).filter((item) => item.id !== worklogId);
}

/** Record files already saved to storage (the store saves the bytes; this saves the details). */
export function addAttachments(workspace: Workspace, issueId: string, files: Pick<Attachment, "id" | "name" | "size" | "contentType">[], ctx: Ctx) {
  if (files.length === 0) invalid("Choose a file first.");
  const [index, issue] = findIssue(workspace, issueId);
  const saved: Attachment[] = files.map((file) => ({ ...file, name: file.name.slice(0, 200), addedAt: ctx.now, authorId: ctx.actorId }));
  workspace.issues[index] = {
    ...issue,
    attachments: [...(issue.attachments ?? []), ...saved],
    activity: [...(issue.activity ?? []), ...saved.map((file) => event(ctx, "attachment", file.name))],
  };
}

export function removeAttachment(workspace: Workspace, issueId: string, attachmentId: string) {
  const [, issue] = findIssue(workspace, issueId);
  issue.attachments = (issue.attachments ?? []).filter((file) => file.id !== attachmentId);
}

export function toggleWatch(workspace: Workspace, issueId: string, ctx: Ctx) {
  const [, issue] = findIssue(workspace, issueId);
  const watchers = new Set(issue.watcherIds ?? []);
  if (watchers.has(ctx.actorId)) watchers.delete(ctx.actorId);
  else watchers.add(ctx.actorId);
  issue.watcherIds = [...watchers];
}

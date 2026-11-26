"use server";

import { attempt } from "@/lib/attempt";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  can,
  type Action,
  type Attachment,
  type Comment,
  type Issue,
  type IssueType,
  type LinkType,
  type Priority,
  type Workspace,
} from "@hermione/domain";
import { event, withChanges } from "@/lib/activity";
import { deleteAttachmentFile, mutateWorkspace, saveAttachmentFile } from "@/lib/local-store";
import { parseDuration } from "@/lib/duration";
import { currentMember, getWorkspace } from "@/lib/workspace";

async function actor(slug: string, action: Action) {
  const result = await getWorkspace(slug);
  if (!result) throw new Error("Workspace not found.");
  const member = currentMember(result.workspace);
  if (!member || !can(member.membership, action)) throw new Error("You don't have permission to do that.");
  return member.user.id;
}

function done(slug: string) {
  revalidatePath(`/w/${slug}`, "layout");
}

function find(workspace: Workspace, issueId: string): [number, Issue] {
  const index = workspace.issues.findIndex((issue) => issue.id === issueId);
  if (index < 0) throw new Error("That issue no longer exists.");
  return [index, workspace.issues[index]!];
}

// ---------------------------------------------------------------- fields

const issueTypes: IssueType[] = ["epic", "story", "task", "bug", "subtask"];
const priorities: Priority[] = ["highest", "high", "medium", "low", "lowest"];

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

function coerce(workspace: Workspace, issue: Issue, field: EditableField, raw: string): Partial<Issue> {
  const value = raw.trim();
  switch (field) {
    case "summary":
      if (!value) throw new Error("Add a summary.");
      return { summary: value.slice(0, 255) };
    case "description":
      return { description: raw };
    case "type":
      if (!issueTypes.includes(value as IssueType)) throw new Error("Pick a type.");
      return { type: value as IssueType };
    case "priority":
      if (!priorities.includes(value as Priority)) throw new Error("Pick a priority.");
      return { priority: value as Priority };
    case "statusId":
      if (!workspace.workflow.statuses.some((status) => status.id === value)) throw new Error("Pick a status.");
      return { statusId: value };
    case "assigneeId":
      if (value && !workspace.users.some((user) => user.id === value)) throw new Error("Pick a person.");
      return { assigneeId: value || null };
    case "sprintId":
      if (value && !(workspace.sprints ?? []).some((sprint) => sprint.id === value && sprint.state !== "closed")) {
        throw new Error("Pick an open sprint.");
      }
      return { sprintId: value || null };
    case "parentId":
      if (value === issue.id) throw new Error("An issue can't be its own parent.");
      if (value && !workspace.issues.some((item) => item.id === value)) throw new Error("Pick a parent.");
      return { parentId: value || null };
    case "storyPoints": {
      if (!value) return { storyPoints: null };
      const n = Number(value);
      if (!Number.isInteger(n) || n < 0 || n > 100) throw new Error("Story points must be a whole number from 0 to 100.");
      return { storyPoints: n };
    }
    case "dueOn":
      if (value && !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error("Use a valid date.");
      return { dueOn: value || null };
    case "labels": {
      const seen = new Set<string>();
      return {
        labels: value
          .split(",")
          .map((label) => label.trim())
          .filter((label) => label && !seen.has(label.toLowerCase()) && seen.add(label.toLowerCase())),
      };
    }
    case "releaseId":
      if (value && !(workspace.releases ?? []).some((release) => release.id === value)) throw new Error("Pick a release.");
      return { releaseId: value || null };
    case "estimateMinutes": {
      if (!value) return { estimateMinutes: null };
      const minutes = parseDuration(value);
      if (minutes === null) throw new Error("Write an estimate like 2h or 1h 30m.");
      return { estimateMinutes: minutes };
    }
  }
}

/** Change one field from the issue page or the peek panel; saves straight away. */
async function updateIssueFieldImpl(slug: string, issueId: string, field: EditableField, value: string) {
  const userId = await actor(slug, field === "statusId" ? "issue.transition" : "issue.edit");
  await mutateWorkspace(slug, (workspace) => {
    const [index, issue] = find(workspace, issueId);
    const next = { ...issue, ...coerce(workspace, issue, field, value) };
    if (field === "assigneeId" && next.assigneeId && !(next.watcherIds ?? []).includes(next.assigneeId)) {
      next.watcherIds = [...(next.watcherIds ?? []), next.assigneeId];
    }
    workspace.issues[index] = withChanges(workspace, issue, next, userId);
  });
  done(slug);
}

// ---------------------------------------------------------------- comments

async function addCommentImpl(slug: string, target: "issue" | "page", id: string, body: string, anchor: string | null = null) {
  const userId = await actor(slug, target === "issue" ? "issue.comment" : "page.comment");
  const text = body.trim();
  if (!text) throw new Error("Write something first.");
  const comment: Comment = { id: randomUUID(), authorId: userId, body: text.slice(0, 10000), createdAt: new Date().toISOString(), anchor };
  await mutateWorkspace(slug, (workspace) => {
    if (target === "issue") {
      const [index, issue] = find(workspace, id);
      const watchers = new Set(issue.watcherIds ?? []);
      watchers.add(userId);
      workspace.issues[index] = {
        ...issue,
        comments: [...issue.comments, comment],
        watcherIds: [...watchers],
        activity: [...(issue.activity ?? []), event(userId, "comment")],
        updatedAt: comment.createdAt,
      };
    } else {
      const page = workspace.pages.find((item) => item.id === id);
      if (!page) throw new Error("That page no longer exists.");
      page.comments = [...page.comments, comment];
    }
  });
  done(slug);
}

function commentsOf(workspace: Workspace, target: "issue" | "page", id: string) {
  if (target === "issue") return find(workspace, id)[1].comments;
  const page = workspace.pages.find((item) => item.id === id);
  if (!page) throw new Error("That page no longer exists.");
  return page.comments;
}

async function editCommentImpl(slug: string, target: "issue" | "page", id: string, commentId: string, body: string) {
  const userId = await actor(slug, target === "issue" ? "issue.comment" : "page.comment");
  const text = body.trim();
  if (!text) throw new Error("A comment can't be empty.");
  await mutateWorkspace(slug, (workspace) => {
    const comment = commentsOf(workspace, target, id).find((item) => item.id === commentId);
    if (!comment) throw new Error("That comment no longer exists.");
    if (comment.authorId !== userId) throw new Error("You can only edit your own comments.");
    comment.body = text.slice(0, 10000);
    comment.editedAt = new Date().toISOString();
  });
  done(slug);
}

async function deleteCommentImpl(slug: string, target: "issue" | "page", id: string, commentId: string) {
  const userId = await actor(slug, target === "issue" ? "issue.comment" : "page.comment");
  await mutateWorkspace(slug, (workspace) => {
    const list = commentsOf(workspace, target, id);
    const comment = list.find((item) => item.id === commentId);
    if (!comment) return;
    if (comment.authorId !== userId) throw new Error("You can only delete your own comments.");
    list.splice(list.indexOf(comment), 1);
  });
  done(slug);
}

// --------------------------------------------------------- archive, delete

async function setArchivedImpl(slug: string, issueIds: string[], archived: boolean) {
  const userId = await actor(slug, "issue.edit");
  await mutateWorkspace(slug, (workspace) => {
    for (const issueId of issueIds) {
      const [index, issue] = find(workspace, issueId);
      workspace.issues[index] = {
        ...issue,
        archived,
        activity: [...(issue.activity ?? []), event(userId, archived ? "archived" : "restored")],
      };
    }
  });
  done(slug);
}

async function deleteIssuesImpl(slug: string, issueIds: string[]) {
  await actor(slug, "issue.edit");
  const ids = new Set(issueIds);
  const removedFiles: string[] = [];
  await mutateWorkspace(slug, (workspace) => {
    for (const issue of workspace.issues) {
      if (ids.has(issue.id)) removedFiles.push(...(issue.attachments ?? []).map((file) => file.id));
    }
    workspace.issues = workspace.issues
      .filter((issue) => !ids.has(issue.id))
      .map((issue) => ({
        ...issue,
        parentId: issue.parentId && ids.has(issue.parentId) ? null : issue.parentId,
        links: (issue.links ?? []).filter((link) => !ids.has(link.issueId)),
      }));
  });
  await Promise.all(removedFiles.map(deleteAttachmentFile));
  done(slug);
}

async function deleteIssueAndLeaveImpl(slug: string, issueId: string) {
  await deleteIssuesImpl(slug, [issueId]);
  redirect(`/w/${slug}/issues`);
}

// ---------------------------------------------------------------- bulk

async function bulkUpdateImpl(slug: string, issueIds: string[], field: EditableField, value: string) {
  const userId = await actor(slug, field === "statusId" ? "issue.transition" : "issue.edit");
  await mutateWorkspace(slug, (workspace) => {
    for (const issueId of issueIds) {
      const [index, issue] = find(workspace, issueId);
      workspace.issues[index] = withChanges(workspace, issue, { ...issue, ...coerce(workspace, issue, field, value) }, userId);
    }
  });
  done(slug);
}

// ---------------------------------------------------------------- rank

/** Put `issueId` just before `beforeId` in the backlog's order (or last). */
async function rankIssueImpl(slug: string, issueId: string, beforeId: string | null, scope: string[]) {
  await actor(slug, "issue.edit");
  await mutateWorkspace(slug, (workspace) => {
    const order = scope.filter((id) => id !== issueId);
    const at = beforeId ? order.indexOf(beforeId) : -1;
    order.splice(at < 0 ? order.length : at, 0, issueId);
    const ranks = workspace.issues.filter((issue) => order.includes(issue.id)).map((issue) => issue.rank).sort((a, b) => a - b);
    const base = ranks[0] ?? 10;
    order.forEach((id, i) => {
      const issue = workspace.issues.find((item) => item.id === id);
      if (issue) issue.rank = base + i * 10;
    });
  });
  done(slug);
}

// ---------------------------------------------------------------- links

const inverse: Record<LinkType, LinkType> = {
  blocks: "is_blocked_by",
  is_blocked_by: "blocks",
  relates: "relates",
  duplicates: "is_duplicated_by",
  is_duplicated_by: "duplicates",
};

async function addLinkImpl(slug: string, issueId: string, type: LinkType, otherId: string) {
  const userId = await actor(slug, "issue.edit");
  if (!(type in inverse)) throw new Error("Pick a link type.");
  if (issueId === otherId) throw new Error("An issue can't link to itself.");
  await mutateWorkspace(slug, (workspace) => {
    const [a, issue] = find(workspace, issueId);
    const [b, other] = find(workspace, otherId);
    const has = (links: Issue["links"], t: LinkType, id: string) => (links ?? []).some((link) => link.type === t && link.issueId === id);
    if (!has(issue.links, type, otherId)) {
      workspace.issues[a] = {
        ...issue,
        links: [...(issue.links ?? []), { type, issueId: otherId }],
        activity: [...(issue.activity ?? []), event(userId, "link", `${type.replaceAll("_", " ")} ${other.key}`)],
      };
    }
    if (!has(other.links, inverse[type], issueId)) {
      workspace.issues[b] = { ...other, links: [...(other.links ?? []), { type: inverse[type], issueId }] };
    }
  });
  done(slug);
}

async function removeLinkImpl(slug: string, issueId: string, type: LinkType, otherId: string) {
  await actor(slug, "issue.edit");
  await mutateWorkspace(slug, (workspace) => {
    for (const [from, to, t] of [
      [issueId, otherId, type],
      [otherId, issueId, inverse[type]],
    ] as const) {
      const issue = workspace.issues.find((item) => item.id === from);
      if (issue) issue.links = (issue.links ?? []).filter((link) => !(link.issueId === to && link.type === t));
    }
  });
  done(slug);
}

// ---------------------------------------------------------------- subtasks

/** Tick a child issue done (first done status) or reopen it (first to-do status). */
async function toggleChildDoneImpl(slug: string, childId: string, doneNow: boolean) {
  const userId = await actor(slug, "issue.transition");
  await mutateWorkspace(slug, (workspace) => {
    const statuses = [...workspace.workflow.statuses].sort((a, b) => a.position - b.position);
    const target = statuses.find((status) => status.category === (doneNow ? "done" : "todo"));
    if (!target) return;
    const [index, issue] = find(workspace, childId);
    workspace.issues[index] = withChanges(workspace, issue, { ...issue, statusId: target.id }, userId);
  });
  done(slug);
}

async function addChildImpl(slug: string, parentId: string, summary: string) {
  const userId = await actor(slug, "issue.create");
  const text = summary.trim().slice(0, 255);
  if (!text) throw new Error("Add a summary.");
  await mutateWorkspace(slug, (workspace) => {
    const [, parent] = find(workspace, parentId);
    const number = Math.max(0, ...workspace.issues.map((issue) => issue.number)) + 1;
    const now = new Date().toISOString();
    const todo = [...workspace.workflow.statuses].sort((a, b) => a.position - b.position)[0]!;
    workspace.issues.push({
      id: randomUUID(),
      number,
      key: `${workspace.project.key}-${number}`,
      type: parent.type === "epic" ? "story" : "subtask",
      summary: text,
      description: "",
      statusId: todo.id,
      priority: "medium",
      reporterId: userId,
      assigneeId: null,
      parentId,
      sprintId: parent.sprintId,
      storyPoints: null,
      rank: Math.max(0, ...workspace.issues.map((issue) => issue.rank)) + 10,
      dueOn: null,
      labels: [],
      comments: [],
      createdAt: now,
      updatedAt: now,
      activity: [event(userId, "created")],
      watcherIds: [userId],
    });
  });
  done(slug);
}

// ---------------------------------------------------------------- work log

async function logWorkImpl(slug: string, issueId: string, spent: string, note: string) {
  const userId = await actor(slug, "issue.edit");
  const minutes = parseDuration(spent);
  if (!minutes) throw new Error("Write the time like 45m, 2h or 1h 30m.");
  await mutateWorkspace(slug, (workspace) => {
    const [index, issue] = find(workspace, issueId);
    workspace.issues[index] = {
      ...issue,
      worklogs: [
        ...(issue.worklogs ?? []),
        { id: randomUUID(), authorId: userId, minutes, note: note.trim().slice(0, 500), loggedAt: new Date().toISOString() },
      ],
      activity: [...(issue.activity ?? []), event(userId, "worklog", spent.trim())],
    };
  });
  done(slug);
}

async function deleteWorklogImpl(slug: string, issueId: string, worklogId: string) {
  await actor(slug, "issue.edit");
  await mutateWorkspace(slug, (workspace) => {
    const [, issue] = find(workspace, issueId);
    issue.worklogs = (issue.worklogs ?? []).filter((item) => item.id !== worklogId);
  });
  done(slug);
}

// ---------------------------------------------------------------- attachments

const maxBytes = 15 * 1024 * 1024;

async function addAttachmentsImpl(slug: string, issueId: string, form: FormData) {
  const userId = await actor(slug, "issue.edit");
  const files = form.getAll("files").filter((item): item is File => item instanceof File && item.size > 0);
  if (files.length === 0) throw new Error("Choose a file first.");
  const saved: Attachment[] = [];
  for (const file of files) {
    if (file.size > maxBytes) throw new Error(`${file.name} is over 15 MB.`);
    const id = randomUUID();
    await saveAttachmentFile(id, new Uint8Array(await file.arrayBuffer()));
    saved.push({
      id,
      name: file.name.slice(0, 200),
      size: file.size,
      contentType: file.type || "application/octet-stream",
      addedAt: new Date().toISOString(),
      authorId: userId,
    });
  }
  await mutateWorkspace(slug, (workspace) => {
    const [index, issue] = find(workspace, issueId);
    workspace.issues[index] = {
      ...issue,
      attachments: [...(issue.attachments ?? []), ...saved],
      activity: [...(issue.activity ?? []), ...saved.map((file) => event(userId, "attachment", file.name))],
    };
  });
  done(slug);
}

async function removeAttachmentImpl(slug: string, issueId: string, attachmentId: string) {
  await actor(slug, "issue.edit");
  await mutateWorkspace(slug, (workspace) => {
    const [, issue] = find(workspace, issueId);
    issue.attachments = (issue.attachments ?? []).filter((file) => file.id !== attachmentId);
  });
  await deleteAttachmentFile(attachmentId);
  done(slug);
}

// ---------------------------------------------------------------- watchers

async function toggleWatchImpl(slug: string, issueId: string) {
  const userId = await actor(slug, "issue.comment");
  await mutateWorkspace(slug, (workspace) => {
    const [, issue] = find(workspace, issueId);
    const watchers = new Set(issue.watcherIds ?? []);
    if (watchers.has(userId)) watchers.delete(userId);
    else watchers.add(userId);
    issue.watcherIds = [...watchers];
  });
  done(slug);
}

// ---------------------------------------------------------------- saved views

async function saveViewImpl(slug: string, name: string, query: string) {
  await actor(slug, "issue.create");
  const label = name.trim().slice(0, 60);
  if (!label) throw new Error("Name the view.");
  await mutateWorkspace(slug, (workspace) => {
    workspace.savedViews = [...(workspace.savedViews ?? []), { id: randomUUID(), name: label, query: query.replace(/^\?/, "") }];
  });
  done(slug);
}

async function deleteViewImpl(slug: string, viewId: string) {
  await actor(slug, "issue.create");
  await mutateWorkspace(slug, (workspace) => {
    workspace.savedViews = (workspace.savedViews ?? []).filter((view) => view.id !== viewId);
  });
  done(slug);
}

// Public actions: each returns { ok, value } or { ok: false, error }.
export async function updateIssueField(...args: Parameters<typeof updateIssueFieldImpl>) {
  return attempt(() => updateIssueFieldImpl(...args));
}
export async function addComment(...args: Parameters<typeof addCommentImpl>) {
  return attempt(() => addCommentImpl(...args));
}
export async function editComment(...args: Parameters<typeof editCommentImpl>) {
  return attempt(() => editCommentImpl(...args));
}
export async function deleteComment(...args: Parameters<typeof deleteCommentImpl>) {
  return attempt(() => deleteCommentImpl(...args));
}
export async function setArchived(...args: Parameters<typeof setArchivedImpl>) {
  return attempt(() => setArchivedImpl(...args));
}
export async function deleteIssues(...args: Parameters<typeof deleteIssuesImpl>) {
  return attempt(() => deleteIssuesImpl(...args));
}
export async function deleteIssueAndLeave(...args: Parameters<typeof deleteIssueAndLeaveImpl>) {
  return attempt(() => deleteIssueAndLeaveImpl(...args));
}
export async function bulkUpdate(...args: Parameters<typeof bulkUpdateImpl>) {
  return attempt(() => bulkUpdateImpl(...args));
}
export async function rankIssue(...args: Parameters<typeof rankIssueImpl>) {
  return attempt(() => rankIssueImpl(...args));
}
export async function addLink(...args: Parameters<typeof addLinkImpl>) {
  return attempt(() => addLinkImpl(...args));
}
export async function removeLink(...args: Parameters<typeof removeLinkImpl>) {
  return attempt(() => removeLinkImpl(...args));
}
export async function toggleChildDone(...args: Parameters<typeof toggleChildDoneImpl>) {
  return attempt(() => toggleChildDoneImpl(...args));
}
export async function addChild(...args: Parameters<typeof addChildImpl>) {
  return attempt(() => addChildImpl(...args));
}
export async function logWork(...args: Parameters<typeof logWorkImpl>) {
  return attempt(() => logWorkImpl(...args));
}
export async function deleteWorklog(...args: Parameters<typeof deleteWorklogImpl>) {
  return attempt(() => deleteWorklogImpl(...args));
}
export async function addAttachments(...args: Parameters<typeof addAttachmentsImpl>) {
  return attempt(() => addAttachmentsImpl(...args));
}
export async function removeAttachment(...args: Parameters<typeof removeAttachmentImpl>) {
  return attempt(() => removeAttachmentImpl(...args));
}
export async function toggleWatch(...args: Parameters<typeof toggleWatchImpl>) {
  return attempt(() => toggleWatchImpl(...args));
}
export async function saveView(...args: Parameters<typeof saveViewImpl>) {
  return attempt(() => saveViewImpl(...args));
}
export async function deleteView(...args: Parameters<typeof deleteViewImpl>) {
  return attempt(() => deleteViewImpl(...args));
}

export async function markInboxRead(slug: string) {
  return attempt(async () => {
    await actor(slug, "issue.comment");
    await mutateWorkspace(slug, (workspace) => {
      workspace.inboxReadAt = new Date().toISOString();
    });
    done(slug);
  });
}

"use server";

import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import type { EditableField } from "@hermione/core";
import type { LinkType } from "@hermione/domain";
import { attempt } from "@/lib/attempt";
import { commit } from "@/lib/commit";
import { deleteAttachmentFile, readWorkspace, saveAttachmentFile } from "@/lib/local-store";

// Rules, permissions and activity live in @hermione/core; these are thin wrappers.
export type { EditableField };

async function updateIssueFieldImpl(slug: string, issueId: string, field: EditableField, value: string) {
  await commit(slug, { type: "issue.set", issueIds: [issueId], field, value });
}

async function addCommentImpl(slug: string, target: "issue" | "page", id: string, body: string, anchor: string | null = null) {
  await commit(slug, { type: "comment.add", target, targetId: id, body, anchor });
}

async function editCommentImpl(slug: string, target: "issue" | "page", id: string, commentId: string, body: string) {
  await commit(slug, { type: "comment.edit", target, targetId: id, commentId, body });
}

async function deleteCommentImpl(slug: string, target: "issue" | "page", id: string, commentId: string) {
  await commit(slug, { type: "comment.delete", target, targetId: id, commentId });
}

async function setArchivedImpl(slug: string, issueIds: string[], archived: boolean) {
  await commit(slug, { type: "issue.archive", issueIds, archived });
}

async function deleteIssuesImpl(slug: string, issueIds: string[]) {
  const { attachmentIds } = await commit(slug, { type: "issue.delete", issueIds });
  await Promise.all(attachmentIds.map(deleteAttachmentFile));
}

async function deleteIssueAndLeaveImpl(slug: string, issueId: string) {
  await deleteIssuesImpl(slug, [issueId]);
  redirect(`/w/${slug}/issues`);
}

async function bulkUpdateImpl(slug: string, issueIds: string[], field: EditableField, value: string) {
  await commit(slug, { type: "issue.set", issueIds, field, value });
}

/** Put `issueId` just before `beforeId` in the backlog's order (or last). */
async function rankIssueImpl(slug: string, issueId: string, beforeId: string | null, scope: string[]) {
  await commit(slug, { type: "issue.rank", issueId, beforeId, scope });
}

async function addLinkImpl(slug: string, issueId: string, type: LinkType, otherId: string) {
  await commit(slug, { type: "link.add", issueId, linkType: type, otherId });
}

async function removeLinkImpl(slug: string, issueId: string, type: LinkType, otherId: string) {
  await commit(slug, { type: "link.remove", issueId, linkType: type, otherId });
}

async function toggleChildDoneImpl(slug: string, childId: string, doneNow: boolean) {
  await commit(slug, { type: "issue.done", issueId: childId, done: doneNow });
}

async function addChildImpl(slug: string, parentId: string, summary: string) {
  await commit(slug, { type: "issue.create", fields: { summary, parentId } });
}

/** Turn a to-do line in a description into a child issue, and the line into a link to it (C21). */
async function taskToIssueImpl(slug: string, issueId: string, text: string) {
  const workspace = await readWorkspace(slug);
  const issue = workspace?.issues.find((item) => item.id === issueId);
  if (!issue) throw new Error("That issue no longer exists.");
  const summary = text.replace(/\s+/g, " ").trim().slice(0, 240);
  if (!summary) throw new Error("That line is empty.");
  const { key } = await commit(slug, { type: "issue.create", fields: { summary, parentId: issueId } });
  const lines = issue.description.split("\n");
  const at = lines.findIndex((line) => /^\s*[-*+] \[ \] /.test(line) && line.replace(/^\s*[-*+] \[ \] /, "").trim() === text.trim());
  if (at >= 0) {
    lines[at] = `${/^\s*[-*+] \[ \] /.exec(lines[at]!)![0]}${key}${lines[at]!.endsWith("\r") ? "\r" : ""}`;
    await commit(slug, { type: "issue.set", issueIds: [issueId], field: "description", value: lines.join("\n") });
  }
  return key;
}

async function logWorkImpl(slug: string, issueId: string, spent: string, note: string) {
  await commit(slug, { type: "worklog.add", issueId, spent, note });
}

async function deleteWorklogImpl(slug: string, issueId: string, worklogId: string) {
  await commit(slug, { type: "worklog.delete", issueId, worklogId });
}

const maxBytes = 15 * 1024 * 1024;

async function addAttachmentsImpl(slug: string, issueId: string, form: FormData) {
  const files = form.getAll("files").filter((item): item is File => item instanceof File && item.size > 0);
  if (files.length === 0) throw new Error("Choose a file first.");
  for (const file of files) if (file.size > maxBytes) throw new Error(`${file.name} is over 15 MB.`);
  const saved = [];
  for (const file of files) {
    const id = randomUUID();
    await saveAttachmentFile(id, new Uint8Array(await file.arrayBuffer()));
    saved.push({ id, name: file.name, size: file.size, contentType: file.type || "application/octet-stream" });
  }
  try {
    await commit(slug, { type: "attachment.add", issueId, files: saved });
  } catch (error) {
    await Promise.all(saved.map((file) => deleteAttachmentFile(file.id)));
    throw error;
  }
  return saved.map((file) => ({ id: file.id, name: file.name, contentType: file.contentType }));
}

async function removeAttachmentImpl(slug: string, issueId: string, attachmentId: string) {
  await commit(slug, { type: "attachment.remove", issueId, attachmentId });
  await deleteAttachmentFile(attachmentId);
}

async function toggleWatchImpl(slug: string, issueId: string) {
  await commit(slug, { type: "issue.watch", issueId });
}

async function saveViewImpl(slug: string, name: string, query: string, page?: "issues" | "backlog" | "board") {
  await commit(slug, { type: "view.save", name, query, page });
}

async function deleteViewImpl(slug: string, viewId: string) {
  await commit(slug, { type: "view.delete", viewId });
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
export async function taskToIssue(...args: Parameters<typeof taskToIssueImpl>) {
  return attempt(() => taskToIssueImpl(...args));
}
export async function reactTo(slug: string, target: "issue" | "page", targetId: string, commentId: string, emoji: string) {
  return attempt(() => commit(slug, { type: "comment.react", target, targetId, commentId, emoji }));
}
export async function voteFor(slug: string, issueId: string) {
  return attempt(() => commit(slug, { type: "issue.vote", issueId }));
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
  return attempt(() => commit(slug, { type: "inbox.read" }));
}

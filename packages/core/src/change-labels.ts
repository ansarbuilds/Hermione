import { fieldLabel, type Workspace } from "@hermione/domain";
import type { Change } from "./changes";

/** A change in a few plain words, for the undo history (C25): "Moved HER-3 to Done". */
export function describeChange(change: Change, workspace: Workspace): string {
  const key = (id: string) => workspace.issues.find((issue) => issue.id === id)?.key ?? (workspace.trash ?? []).find((item) => item.id === id)?.issue?.key ?? "an issue";
  const keys = (ids: string[]) => (ids.length === 1 ? key(ids[0]!) : `${ids.length} issues`);
  const status = (id: string) => workspace.workflow.statuses.find((item) => item.id === id)?.name ?? "another status";
  const page = (id: string) => workspace.pages.find((item) => item.id === id)?.title ?? (workspace.trash ?? []).find((item) => item.id === id)?.page?.title ?? "a page";
  const sprint = (id: string) => (workspace.sprints ?? []).find((item) => item.id === id)?.name ?? "a sprint";
  switch (change.type) {
    case "issue.create":
      return `Created “${change.fields.summary ?? "an issue"}”`;
    case "issue.update":
      return `Edited ${keys(change.issueIds)}`;
    case "issue.set":
      return change.field === "statusId" ? `Moved ${keys(change.issueIds)} to ${status(change.value)}` : `Changed ${(fieldLabel[change.field] ?? change.field).toLowerCase()} on ${keys(change.issueIds)}`;
    case "issue.move":
      return `Moved ${key(change.issueId)} to ${status(change.statusId)}`;
    case "issue.rank":
      return `Reordered ${key(change.issueId)}`;
    case "issue.archive":
      return `${change.archived ? "Archived" : "Restored"} ${keys(change.issueIds)}`;
    case "issue.delete":
      return `Deleted ${keys(change.issueIds)}`;
    case "issue.done":
      return `Marked ${key(change.issueId)} ${change.done ? "done" : "not done"}`;
    case "issue.triage":
      return `Triage: ${change.decision} ${keys(change.issueIds)}`;
    case "issue.dates":
      return `Changed dates on ${key(change.issueId)}`;
    case "issue.vote":
      return `Voted on ${key(change.issueId)}`;
    case "issue.watch":
      return `Watched ${key(change.issueId)}`;
    case "link.add":
      return `Linked ${key(change.issueId)} and ${key(change.otherId)}`;
    case "link.remove":
      return `Unlinked ${key(change.issueId)} and ${key(change.otherId)}`;
    case "comment.add":
      return `Commented on ${change.target === "issue" ? key(change.targetId) : page(change.targetId)}`;
    case "comment.edit":
      return "Edited a comment";
    case "comment.delete":
      return "Deleted a comment";
    case "comment.react":
      return `Reacted ${change.emoji}`;
    case "worklog.add":
      return `Logged ${change.spent} on ${key(change.issueId)}`;
    case "worklog.delete":
      return `Removed time from ${key(change.issueId)}`;
    case "attachment.add":
      return `Attached ${change.files.length === 1 ? change.files[0]!.name : `${change.files.length} files`} to ${key(change.issueId)}`;
    case "attachment.remove":
      return `Removed a file from ${key(change.issueId)}`;
    case "sprint.create":
      return `Planned ${change.name || "a sprint"}`;
    case "sprint.update":
      return `Edited ${sprint(change.sprintId)}`;
    case "sprint.start":
      return `Started ${sprint(change.sprintId)}`;
    case "sprint.complete":
      return `Completed ${sprint(change.sprintId)}`;
    case "sprint.delete":
      return `Deleted ${sprint(change.sprintId)}`;
    case "sprint.plan":
      return `Moved ${keys(change.issueIds)} to ${change.sprintId ? sprint(change.sprintId) : "the backlog"}`;
    case "page.create":
      return `Created the page “${change.title}”`;
    case "page.update":
      return `Edited “${page(change.pageId)}”`;
    case "page.restore":
      return `Restored an older version of “${page(change.pageId)}”`;
    case "page.move":
      return `Moved “${page(change.pageId)}”`;
    case "page.archive":
      return `${change.archived ? "Archived" : "Restored"} “${page(change.pageId)}”`;
    case "page.delete":
      return `Deleted “${page(change.pageId)}”`;
    case "trash.restore":
      return `Restored ${change.ids.length === 1 ? "an item" : `${change.ids.length} items`} from the Trash`;
    case "trash.purge":
      return "Emptied part of the Trash";
    case "project.clear":
      return `Cleared the project (${change.parts.join(", ")})`;
    case "automation.save":
      return change.rule.id ? "Changed an automation rule" : "Added an automation rule";
    case "automation.delete":
      return "Removed an automation rule";
    case "status.rules":
      return `Changed the rules for ${status(change.statusId)}`;
    case "goal.save":
      return change.id ? `Edited the goal “${change.title}”` : `Added the goal “${change.title}”`;
    case "goal.delete":
      return "Removed a goal";
    case "pageTemplate.save":
      return change.id ? `Edited the page template “${change.name}”` : `Saved the page template “${change.name}”`;
    case "page.meta":
      return change.private === true ? "Made a page private" : change.private === false ? "Shared a page with the project" : "Changed a page's labels";
    case "pageTemplate.delete":
      return "Removed a page template";
    case "goal.link":
      return change.goalId ? `Linked ${keys(change.issueIds)} to a goal` : `Unlinked ${keys(change.issueIds)} from its goal`;
    case "issue.import":
      return `Imported ${change.rows.length} issues`;
    default:
      return change.type.replace(/\./g, " ").replace(/^\w/, (c) => c.toUpperCase());
  }
}

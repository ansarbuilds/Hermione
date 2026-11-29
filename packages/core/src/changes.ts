import type { Action, Attachment, CustomFieldType, Issue, LinkType, Page, StatusCategory, Workspace } from "@hermione/domain";
import { allowed, CoreError, type Ctx, invalid } from "./context";
import * as issues from "./issues";
import type { CommentTarget, CreateIssue, EditableField, IssueFields } from "./issues";
import * as pages from "./pages";
import type { PageInput, PageVersionSource } from "./pages";
import * as project from "./project";
import type { ImportRow } from "./project";
import * as sprints from "./sprints";
import type { ReleaseInput, SprintInput } from "./sprints";
import * as recurring from "./recurring";
import * as trash from "./trash";
import * as goals from "./goals";
import * as pageTemplates from "./page-templates";
import * as automations from "./automations";
import type { AutomationInput } from "./automations";
import type { RecurringInput } from "./recurring";

/**
 * Every change a person can make, as plain data. Changes can be logged, sent
 * between devices, replayed in tests and shown in history.
 */
export type Change =
  | ({ type: "issue.create" } & CreateIssue)
  | { type: "issue.update"; issueIds: string[]; fields: Partial<IssueFields>; via?: string }
  /** One field as typed (inline edit, bulk edit). */
  | { type: "issue.set"; issueIds: string[]; field: EditableField; value: string }
  | { type: "issue.move"; issueId: string; statusId: string; beforeId?: string | null }
  | { type: "issue.rank"; issueId: string; beforeId: string | null; scope: string[] }
  | { type: "issue.archive"; issueIds: string[]; archived: boolean }
  | { type: "issue.triage"; issueIds: string[]; decision: "accept" | "snooze" | "decline"; until?: string }
  | { type: "project.triage"; on: boolean }
  /** Moves the issues to the Trash (C24); `trash.purge` deletes for good. */
  | { type: "issue.delete"; issueIds: string[] }
  | { type: "trash.restore"; ids: string[] }
  /** The given items, or (ids null) everything past 30 days. */
  | { type: "trash.purge"; ids: string[] | null }
  | { type: "issue.done"; issueId: string; done: boolean }
  | { type: "issue.watch"; issueId: string }
  | { type: "link.add"; issueId: string; linkType: LinkType; otherId: string }
  | { type: "link.remove"; issueId: string; linkType: LinkType; otherId: string }
  | { type: "comment.add"; target: CommentTarget; targetId: string; body: string; anchor?: string | null }
  | { type: "comment.edit"; target: CommentTarget; targetId: string; commentId: string; body: string }
  | { type: "comment.delete"; target: CommentTarget; targetId: string; commentId: string }
  | { type: "comment.react"; target: CommentTarget; targetId: string; commentId: string; emoji: string }
  | { type: "issue.vote"; issueId: string }
  | { type: "worklog.add"; issueId: string; spent: string; note: string }
  | { type: "worklog.delete"; issueId: string; worklogId: string }
  | { type: "attachment.add"; issueId: string; files: Pick<Attachment, "id" | "name" | "size" | "contentType">[] }
  | { type: "attachment.remove"; issueId: string; attachmentId: string }
  | { type: "view.save"; name: string; query: string; page?: "issues" | "backlog" | "board" }
  | { type: "view.delete"; viewId: string }
  | { type: "inbox.read" }
  | { type: "board.wip"; statusId: string; limit: number | null }
  | { type: "issue.dates"; issueId: string; startOn: string | null; dueOn: string | null }
  | ({ type: "sprint.create" } & SprintInput)
  | ({ type: "sprint.update"; sprintId: string } & SprintInput)
  | { type: "sprint.start"; sprintId: string }
  | { type: "sprint.complete"; sprintId: string; destination: string }
  | { type: "sprint.delete"; sprintId: string }
  | { type: "sprint.plan"; issueIds: string[]; sprintId: string | null }
  | ({ type: "release.save" } & ReleaseInput)
  | { type: "release.set"; releaseId: string; released: boolean }
  | { type: "release.delete"; releaseId: string }
  | ({ type: "page.create" } & PageInput)
  | ({ type: "page.update"; pageId: string } & PageInput)
  /** `older` is the version's content, read from the page's history by the store. */
  | { type: "page.restore"; pageId: string; older: { title: string; body: string } }
  | { type: "page.move"; pageId: string; parentId: string | null; beforeId: string | null }
  | { type: "page.look"; pageId: string; icon?: string | null; cover?: string | null }
  | { type: "page.archive"; pageId: string; archived: boolean }
  | { type: "page.meta"; pageId: string; labels?: string[]; private?: boolean }
  | { type: "page.delete"; pageId: string }
  | { type: "project.update"; name: string; description: string }
  | { type: "project.look"; icon?: string | null; color?: string | null }
  | { type: "project.archive"; archived: boolean }
  /** Start the project fresh: issues and pages go to the Trash, sprints and releases are removed. One undo step. */
  | { type: "project.clear"; parts: trash.ClearPart[] }
  | { type: "automation.save"; rule: AutomationInput }
  | { type: "automation.delete"; id: string }
  | { type: "goal.save"; id?: string; title: string; quarter: string; description?: string }
  | { type: "goal.delete"; goalId: string }
  | { type: "pageTemplate.save"; id?: string; name: string; description?: string; icon?: string; title: string; body: string }
  | { type: "pageTemplate.delete"; id: string }
  | { type: "goal.link"; issueIds: string[]; goalId: string | null }
  | { type: "status.save"; id?: string; name: string; category: StatusCategory }
  | { type: "status.move"; statusId: string; direction: -1 | 1 }
  | { type: "status.rules"; statusId: string; from: string[] | null; requires: string[] }
  | { type: "status.delete"; statusId: string; targetId: string }
  | { type: "person.save"; id?: string; name: string; handle: string; email: string }
  | { type: "person.remove"; userId: string }
  | { type: "label.save"; name: string; rename?: string; color: string }
  | { type: "label.delete"; name: string }
  | { type: "field.save"; id?: string; name: string; fieldType: CustomFieldType; options: string }
  | { type: "field.delete"; fieldId: string }
  | { type: "recurring.save"; rule: RecurringInput }
  | { type: "recurring.delete"; id: string }
  | { type: "recurring.run"; today: string }
  | { type: "field.value"; issueId: string; fieldId: string; value: string }
  | { type: "issue.import"; rows: ImportRow[] };

export type ChangeType = Change["type"];

/** One record's fields as they were and as they became. Null: it didn't exist (created) or no longer does (deleted). */
export type ValueChange<T> = { before: Partial<T> | null; after: Partial<T> | null };

/**
 * What a change did, field by field. Issues and pages list only the fields
 * that changed (all of them when created or deleted); other parts of the
 * workspace (workflow, sprints, labels…) are listed whole when they changed.
 */
export type ChangeValues = {
  issues: Record<string, ValueChange<Issue>>;
  pages: Record<string, ValueChange<Page>>;
  workspace: Partial<Record<keyof Workspace, { before: unknown; after: unknown }>>;
};

/** What happened, for history, notifications and sync. */
export type ChangeRecord = {
  id: string;
  at: string;
  actorId: string;
  type: ChangeType;
  /** Ids of the issues, pages or other records the change touched. */
  targets: string[];
  /** Before and after, when the change was applied with `apply` (which keeps the workspace as it was). */
  values?: ChangeValues;
};

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

function diffById<T extends { id: string }>(before: T[], after: T[]): Record<string, ValueChange<T>> {
  const out: Record<string, ValueChange<T>> = {};
  const now = new Map(after.map((item) => [item.id, item]));
  for (const was of before) {
    const next = now.get(was.id);
    if (!next) {
      out[was.id] = { before: was, after: null };
      continue;
    }
    if (same(was, next)) continue;
    const old: Partial<T> = {};
    const changed: Partial<T> = {};
    for (const key of new Set([...Object.keys(was), ...Object.keys(next)]) as Set<keyof T>) {
      if (!same(was[key], next[key])) {
        old[key] = was[key];
        changed[key] = next[key];
      }
    }
    out[was.id] = { before: old, after: changed };
  }
  const existed = new Set(before.map((item) => item.id));
  for (const item of after) if (!existed.has(item.id)) out[item.id] = { before: null, after: item };
  return out;
}

/** The values a change altered, from the workspace before it and after it. */
export function diffValues(before: Workspace, after: Workspace): ChangeValues {
  const workspace: ChangeValues["workspace"] = {};
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)]) as Set<keyof Workspace>) {
    if (key === "issues" || key === "pages") continue;
    if (!same(before[key], after[key])) workspace[key] = { before: before[key], after: after[key] };
  }
  return { issues: diffById(before.issues, after.issues), pages: diffById(before.pages, after.pages), workspace };
}

/** What each change returns to the caller. */
export type Result = {
  "issue.create": { id: string; key: string };
  "recurring.run": string[];
  "issue.delete": { attachmentIds: string[] };
  "trash.purge": { attachmentIds: string[] };
  "goal.save": { id: string };
  "pageTemplate.save": { id: string };
  "automation.save": { id: string };
  "comment.add": { id: string };
  "sprint.create": { id: string };
  "release.save": { id: string };
  "page.create": { id: string; slug: string };
  /** The old content when the edit changed it, to keep in the page's history. */
  "page.update": { previous: PageVersionSource | null; slug: string };
  "page.restore": { previous: PageVersionSource; slug: string };
  "issue.import": { count: number };
  "project.clear": trash.Cleared;
};
export type ResultOf<T extends ChangeType> = T extends keyof Result ? Result[T] : undefined;

export type Applied<C extends Change = Change> = { workspace: Workspace; record: ChangeRecord; result: ResultOf<C["type"]> };

/** The permission a change needs. */
export function permissionFor(change: Change): Action {
  switch (change.type) {
    case "issue.create":
      return "issue.create";
    case "issue.set":
      return change.field === "statusId" ? "issue.transition" : "issue.edit";
    case "issue.update":
      return Object.keys(change.fields).length === 1 && "statusId" in change.fields ? "issue.transition" : "issue.edit";
    case "issue.move":
    case "issue.done":
      return "issue.transition";
    case "issue.triage":
      return "issue.edit";
    case "issue.watch":
    case "issue.vote":
    case "inbox.read":
      return "issue.comment";
    case "comment.add":
    case "comment.edit":
    case "comment.delete":
    case "comment.react":
      return change.target === "issue" ? "issue.comment" : "page.comment";
    case "view.save":
    case "view.delete":
      return "issue.create";
    case "board.wip":
    case "sprint.create":
    case "sprint.update":
    case "sprint.start":
    case "sprint.complete":
    case "sprint.delete":
      return "board.manage";
    case "release.save":
    case "release.set":
    case "release.delete":
      return "project.manage";
    case "page.create":
    case "pageTemplate.save":
    case "pageTemplate.delete":
      return "page.create";
    case "project.update":
    case "project.look":
    case "project.archive":
    case "project.clear":
    case "goal.save":
    case "goal.delete":
    case "goal.link":
    case "automation.save":
    case "automation.delete":
    case "project.triage":
    case "status.save":
    case "status.rules":
    case "status.move":
    case "status.delete":
    case "label.save":
    case "label.delete":
    case "field.save":
    case "field.delete":
    case "recurring.save":
    case "recurring.delete":
      return "project.manage";
    case "person.save":
    case "person.remove":
      return "workspace.manage";
    case "issue.import":
      return "issue.create";
    case "page.update":
    case "page.restore":
    case "page.move":
    case "page.look":
    case "page.archive":
    case "page.meta":
    case "page.delete":
      return "page.edit";
    default:
      return "issue.edit";
  }
}

function targetsOf(change: Change, result: unknown): string[] {
  if ("issueIds" in change) return change.issueIds;
  if ((change.type === "trash.restore" || change.type === "trash.purge") && change.ids) return change.ids;
  if (change.type === "issue.create") return [(result as { id: string }).id];
  if ("issueId" in change) return "otherId" in change ? [change.issueId, change.otherId] : [change.issueId];
  if ("targetId" in change) return [change.targetId];
  if (change.type === "board.wip") return [change.statusId];
  if ("sprintId" in change && change.sprintId) return [change.sprintId];
  if ("releaseId" in change) return [change.releaseId];
  if ("pageId" in change) return [change.pageId];
  if ("statusId" in change) return [change.statusId];
  if ("userId" in change) return [change.userId];
  if ("fieldId" in change) return [change.fieldId];
  if ("goalId" in change && change.goalId) return [change.goalId];
  if (result && typeof result === "object" && "id" in result) return [(result as { id: string }).id];
  return [];
}

/**
 * Apply a change to `draft` in place. Checks permission first; throws
 * CoreError with a readable message when the change can't be made.
 */
export function applyDraft<C extends Change>(draft: Workspace, change: C, ctx: Ctx): { record: ChangeRecord; result: ResultOf<C["type"]> } {
  allowed(draft, ctx, permissionFor(change));
  pages.guardPrivate(draft, change, ctx);
  let result: unknown;
  const c = change as Change;
  // Rules (C27) look at what was created or moved. Not for restoring from the Trash or editing the rules.
  const watch = (draft.automations ?? []).some((rule) => rule.enabled) && !["trash.restore", "automation.save", "automation.delete"].includes(c.type) ? automations.statusSnapshot(draft) : null;
  switch (c.type) {
    case "issue.create": {
      const issue = issues.createIssue(draft, c, ctx);
      result = { id: issue.id, key: issue.key };
      break;
    }
    case "issue.update":
      issues.updateIssues(draft, c.issueIds, c.fields, ctx, c.via);
      break;
    case "issue.set":
      issues.updateIssues(draft, c.issueIds, issues.parseField(c.field, c.value), ctx);
      break;
    case "issue.move":
      issues.moveIssue(draft, c.issueId, c.statusId, c.beforeId ?? null, ctx);
      break;
    case "issue.rank":
      issues.rankIssue(draft, c.issueId, c.beforeId, c.scope);
      break;
    case "issue.archive":
      issues.setArchived(draft, c.issueIds, c.archived, ctx);
      break;
    case "issue.triage":
      issues.triageIssues(draft, c.issueIds, c.decision, c.until, ctx);
      break;
    case "project.triage":
      draft.project = { ...draft.project, triage: c.on };
      break;
    case "issue.delete":
      trash.trashIssues(draft, c.issueIds, ctx);
      // Files stay on disk while the issue is in the Trash.
      result = { attachmentIds: [] };
      break;
    case "trash.restore":
      trash.restoreFromTrash(draft, c.ids);
      break;
    case "trash.purge":
      result = { attachmentIds: trash.purgeTrash(draft, c.ids, ctx.now) };
      break;
    case "issue.done":
      issues.setDone(draft, c.issueId, c.done, ctx);
      break;
    case "issue.watch":
      issues.toggleWatch(draft, c.issueId, ctx);
      break;
    case "issue.vote":
      issues.toggleVote(draft, c.issueId, ctx);
      break;
    case "comment.react":
      issues.toggleReaction(draft, c.target, c.targetId, c.commentId, c.emoji, ctx);
      break;
    case "link.add":
      issues.addLink(draft, c.issueId, c.linkType, c.otherId, ctx);
      break;
    case "link.remove":
      issues.removeLink(draft, c.issueId, c.linkType, c.otherId);
      break;
    case "comment.add":
      result = { id: issues.addComment(draft, c.target, c.targetId, c.body, c.anchor ?? null, ctx).id };
      break;
    case "comment.edit":
      issues.editComment(draft, c.target, c.targetId, c.commentId, c.body, ctx);
      break;
    case "comment.delete":
      issues.deleteComment(draft, c.target, c.targetId, c.commentId, ctx);
      break;
    case "worklog.add":
      issues.logWork(draft, c.issueId, c.spent, c.note, ctx);
      break;
    case "worklog.delete":
      issues.deleteWorklog(draft, c.issueId, c.worklogId);
      break;
    case "attachment.add":
      issues.addAttachments(draft, c.issueId, c.files, ctx);
      break;
    case "attachment.remove":
      issues.removeAttachment(draft, c.issueId, c.attachmentId);
      break;
    case "view.save": {
      const name = c.name.trim().slice(0, 60);
      if (!name) invalid("Name the view.");
      draft.savedViews = [...(draft.savedViews ?? []), { id: ctx.id(), name, query: c.query.replace(/^\?/, ""), ...(c.page && c.page !== "issues" ? { page: c.page } : {}) }];
      break;
    }
    case "view.delete":
      draft.savedViews = (draft.savedViews ?? []).filter((view) => view.id !== c.viewId);
      break;
    case "inbox.read":
      draft.inboxReadAt = ctx.now;
      break;
    case "board.wip": {
      const status = draft.workflow.statuses.find((item) => item.id === c.statusId);
      if (!status) throw new CoreError("That column no longer exists.", "not_found");
      status.wipLimit = c.limit === null || !Number.isFinite(c.limit) || c.limit <= 0 ? null : Math.min(99, Math.round(c.limit));
      break;
    }
    case "issue.dates":
      sprints.setDates(draft, c.issueId, c.startOn, c.dueOn, ctx);
      break;
    case "sprint.create":
      result = { id: sprints.createSprint(draft, c, ctx).id };
      break;
    case "sprint.update":
      sprints.updateSprint(draft, c.sprintId, c);
      break;
    case "sprint.start":
      sprints.startSprint(draft, c.sprintId);
      break;
    case "sprint.complete":
      sprints.completeSprint(draft, c.sprintId, c.destination, ctx);
      break;
    case "sprint.delete":
      sprints.deleteSprint(draft, c.sprintId);
      break;
    case "sprint.plan":
      sprints.moveToSprint(draft, c.issueIds, c.sprintId, ctx);
      break;
    case "release.save":
      result = { id: sprints.saveRelease(draft, c, ctx) };
      break;
    case "release.set":
      sprints.setReleased(draft, c.releaseId, c.released);
      break;
    case "release.delete":
      sprints.deleteRelease(draft, c.releaseId);
      break;
    case "page.create": {
      const page = pages.createPage(draft, c, ctx);
      result = { id: page.id, slug: page.slug };
      break;
    }
    case "page.update":
      result = { previous: pages.updatePage(draft, c.pageId, c, ctx), slug: pages.findPage(draft, c.pageId).slug };
      break;
    case "page.restore":
      result = { previous: pages.restorePage(draft, c.pageId, c.older, ctx), slug: pages.findPage(draft, c.pageId).slug };
      break;
    case "page.move":
      pages.movePage(draft, c.pageId, c.parentId, c.beforeId);
      break;
    case "page.look":
      pages.setPageLook(draft, c.pageId, c);
      break;
    case "page.archive":
      pages.setPageArchived(draft, c.pageId, c.archived);
      break;
    case "page.meta":
      pages.setPageMeta(draft, c.pageId, c, ctx);
      break;
    case "page.delete":
      trash.trashPage(draft, c.pageId, ctx);
      break;
    case "project.look":
      project.setProjectLook(draft, c);
      break;
    case "status.rules":
      project.setStatusRules(draft, c.statusId, c.from, c.requires);
      break;
    case "goal.save":
      result = { id: goals.saveGoal(draft, c, ctx) };
      break;
    case "pageTemplate.save":
      result = { id: pageTemplates.savePageTemplate(draft, c, ctx) };
      break;
    case "pageTemplate.delete":
      pageTemplates.deletePageTemplate(draft, c.id);
      break;
    case "automation.save":
      result = { id: automations.saveAutomation(draft, c.rule, ctx) };
      break;
    case "automation.delete":
      automations.deleteAutomation(draft, c.id);
      break;
    case "goal.delete":
      goals.deleteGoal(draft, c.goalId);
      break;
    case "goal.link":
      goals.linkGoal(draft, c.issueIds, c.goalId);
      break;
    case "project.archive":
      project.setProjectArchived(draft, c.archived);
      break;
    case "project.update":
      project.updateProject(draft, c);
      break;
    case "project.clear":
      result = trash.clearProject(draft, c.parts, ctx);
      break;
    case "status.save":
      project.saveStatus(draft, c, ctx);
      break;
    case "status.move":
      project.moveStatus(draft, c.statusId, c.direction);
      break;
    case "status.delete":
      project.deleteStatus(draft, c.statusId, c.targetId);
      break;
    case "person.save":
      project.savePerson(draft, c, ctx);
      break;
    case "person.remove":
      project.removePerson(draft, c.userId, ctx);
      break;
    case "label.save":
      project.saveLabel(draft, c);
      break;
    case "label.delete":
      project.deleteLabel(draft, c.name);
      break;
    case "field.save":
      project.saveCustomField(draft, { id: c.id, name: c.name, type: c.fieldType, options: c.options }, ctx);
      break;
    case "recurring.save":
      recurring.saveRecurring(draft, c.rule, ctx);
      break;
    case "recurring.delete":
      recurring.deleteRecurring(draft, c.id);
      break;
    case "recurring.run":
      result = recurring.runRecurring(draft, c.today, ctx);
      break;
    case "field.delete":
      project.deleteCustomField(draft, c.fieldId);
      break;
    case "field.value":
      project.setCustomValue(draft, c.issueId, c.fieldId, c.value, ctx);
      break;
    case "issue.import":
      result = { count: project.importIssues(draft, c.rows, ctx) };
      break;
    default: {
      const never: never = c;
      invalid(`Unknown change ${(never as { type: string }).type}.`);
    }
  }
  if (watch) automations.runAutomations(draft, watch, ctx);
  const record: ChangeRecord = { id: ctx.id(), at: ctx.now, actorId: ctx.actorId, type: c.type, targets: targetsOf(c, result) };
  return { record, result: result as ResultOf<C["type"]> };
}

/** Apply a change and return a new workspace; `workspace` is left untouched. */
export function apply<C extends Change>(workspace: Workspace, change: C, ctx: Ctx): Applied<C> {
  const draft = structuredClone(workspace);
  const { record, result } = applyDraft(draft, change, ctx);
  return { workspace: draft, record: { ...record, values: diffValues(workspace, draft) }, result };
}

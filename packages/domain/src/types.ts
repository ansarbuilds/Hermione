export type OrgRole = "owner" | "admin" | "member" | "guest";
export type ProjectRole = "admin" | "contributor" | "viewer";
export type ProjectType = "software" | "business" | "service";
export type IssueType = "epic" | "story" | "task" | "bug" | "subtask";
export type Priority = "highest" | "high" | "medium" | "low" | "lowest";
export type StatusCategory = "todo" | "in_progress" | "done";
export type SprintState = "future" | "active" | "closed";
export type PageStatus = "current" | "archived";

export type Action =
  | "workspace.manage"
  | "project.manage"
  | "board.manage"
  | "issue.create"
  | "issue.edit"
  | "issue.transition"
  | "issue.comment"
  | "page.create"
  | "page.edit"
  | "page.publish"
  | "page.comment";

export interface Actor {
  orgRole: OrgRole;
  projectRole?: ProjectRole;
}

export interface User {
  id: string;
  name: string;
  handle: string;
  email: string;
}

export interface Membership {
  userId: string;
  orgRole: OrgRole;
  projectRole: ProjectRole;
}

export interface Project {
  id: string;
  key: string;
  name: string;
  description: string;
  type: ProjectType;
  /** Issues captured quickly (⌘K, the menu bar) land in Triage first (C1). */
  triage?: boolean;
  /** An emoji for the sidebar and switcher (C30). */
  icon?: string | null;
  /** One of the project colours (C30). */
  color?: string | null;
  /** Archived projects leave the switcher's main list; nothing is deleted. */
  archived?: boolean;
}

export interface Status {
  id: string;
  key: string;
  name: string;
  category: StatusCategory;
  position: number;
  /** Most issues the column should hold before the board warns. */
  wipLimit?: number | null;
  /** Only issues in these statuses may move here (C26); any when empty or unset. */
  from?: string[];
  /** Fields an issue needs before it can move here (C26). */
  requires?: RequirableField[];
}

export type RequirableField = "assigneeId" | "storyPoints" | "dueOn" | "description" | "estimateMinutes";

export interface Workflow {
  id: string;
  name: string;
  statuses: Status[];
}

export interface Sprint {
  id: string;
  name: string;
  goal: string;
  state: SprintState;
  startsOn: string;
  endsOn: string;
  /** Set when the sprint is completed. */
  completedAt?: string | null;
  /** Points done and committed when it closed, kept for velocity. */
  report?: SprintReport | null;
}

export interface SprintReport {
  committedPoints: number;
  completedPoints: number;
  completedIssueIds: string[];
  carriedIssueIds: string[];
}

export interface Comment {
  id: string;
  authorId: string;
  body: string;
  createdAt: string;
  editedAt?: string | null;
  /** For a comment on selected page text: the quoted text. */
  anchor?: string | null;
  /** Emoji reactions (C23): emoji → who reacted. */
  reactions?: Record<string, string[]>;
}

export type LinkType = "blocks" | "is_blocked_by" | "relates" | "duplicates" | "is_duplicated_by";

export interface IssueLink {
  type: LinkType;
  issueId: string;
}

export interface Worklog {
  id: string;
  authorId: string;
  minutes: number;
  note: string;
  loggedAt: string;
}

export interface Attachment {
  id: string;
  name: string;
  size: number;
  contentType: string;
  addedAt: string;
  authorId: string;
  /** With sync on: the name the sealed file is stored under on the relay (E10), fetched when opened. */
  blob?: string;
}

export interface Activity {
  id: string;
  actorId: string;
  at: string;
  /** "created", a field name, or an event like "comment" or "link". */
  field: string;
  from?: string | null;
  to?: string | null;
  /** How the change was made, when not by hand: "the assistant: “make it urgent”" (D7). */
  via?: string | null;
}

export interface Release {
  id: string;
  name: string;
  description: string;
  releaseOn: string | null;
  released: boolean;
}

export interface LabelMeta {
  name: string;
  color: string;
}

export type CustomFieldType = "text" | "number" | "select" | "date";

export interface CustomField {
  id: string;
  name: string;
  type: CustomFieldType;
  options?: string[];
}

export interface SavedView {
  id: string;
  name: string;
  /** The issue list's query string, e.g. "status=todo&assignee=…". */
  query: string;
  /** Where it applies (C9); the issue list when not set. */
  page?: "issues" | "backlog" | "board";
}

/** An issue made again on a schedule (C6): "every Monday: update dependencies". */
export interface Recurring {
  id: string;
  summary: string;
  type: IssueType;
  priority: Priority;
  assigneeId: string | null;
  labels: string[];
  every: "day" | "weekday" | "week" | "2weeks" | "month";
  /** The next day an issue is due to be made. */
  next: string;
  paused?: boolean;
}

export interface Issue {
  id: string;
  number: number;
  key: string;
  type: IssueType;
  summary: string;
  description: string;
  statusId: string;
  priority: Priority;
  reporterId: string;
  assigneeId: string | null;
  parentId: string | null;
  sprintId: string | null;
  storyPoints: number | null;
  /** A fractional rank (see rank.ts); compare with compareRank. */
  rank: string;
  dueOn: string | null;
  labels: string[];
  comments: Comment[];
  createdAt: string;
  updatedAt: string;
  links?: IssueLink[];
  worklogs?: Worklog[];
  estimateMinutes?: number | null;
  attachments?: Attachment[];
  activity?: Activity[];
  watcherIds?: string[];
  releaseId?: string | null;
  /** When work is planned to start; the roadmap draws from here to `dueOn`. */
  startOn?: string | null;
  customFields?: Record<string, string | number | null>;
  archived?: boolean;
  /** Waiting in Triage to be accepted, snoozed or declined (C1). */
  triage?: boolean;
  /** Snoozed in Triage until this day. */
  snoozedUntil?: string | null;
  /** The goal this epic counts towards (C28). */
  goalId?: string | null;
  /** People who voted for this issue (C23). */
  votes?: string[];
  /** The recurring rule and day that made this issue, so a day is never made twice. */
  recurring?: { id: string; on: string } | null;
}

export interface Space {
  id: string;
  key: string;
  name: string;
  description: string;
}

export interface Page {
  id: string;
  title: string;
  slug: string;
  parentId: string | null;
  body: string;
  status: PageStatus;
  position: number;
  authorId: string;
  updatedAt: string;
  comments: Comment[];
  /** An emoji shown beside the title. */
  icon?: string | null;
  /** A CSS gradient or colour name for the cover band. */
  cover?: string | null;
  /** Labels for finding pages (C35). */
  labels?: string[];
  /** Only its author sees a private page (C35). */
  private?: boolean;
}

/** An automation rule (C27): when something happens to an issue, do one thing. */
export type AutomationTrigger = { on: "created"; label?: string | null; type?: IssueType | null } | { on: "moved"; statusId: string };
export type AutomationAction =
  | { do: "priority"; value: Priority }
  | { do: "assign"; userId: string }
  | { do: "label"; value: string }
  | { do: "status"; statusId: string }
  | { do: "close_children" }
  | { do: "current_sprint" };

export interface Automation {
  id: string;
  name: string;
  when: AutomationTrigger;
  then: AutomationAction;
  enabled: boolean;
}

/** A goal for a quarter that epics count towards (C28). */
export interface Goal {
  id: string;
  title: string;
  /** "2026-Q4". */
  quarter: string;
  description?: string;
}

/** A page template a team saved for itself (C34). */
export interface PageTemplateRecord {
  id: string;
  name: string;
  description: string;
  icon: string;
  title: string;
  body: string;
}

/** Something deleted, kept 30 days so it can be restored (C24). */
export interface TrashItem {
  id: string;
  kind: "issue" | "page";
  deletedAt: string;
  deletedBy: string;
  issue?: Issue;
  page?: Page;
  /** Children that pointed at it, so restoring puts them back under it. */
  childIds?: string[];
}

export interface Workspace {
  id: string;
  slug: string;
  name: string;
  project: Project;
  workflow: Workflow;
  users: User[];
  memberships: Membership[];
  /** The active sprint, kept in step with `sprints`. */
  sprint: Sprint | null;
  issues: Issue[];
  space: Space;
  pages: Page[];
  sprints?: Sprint[];
  releases?: Release[];
  labels?: LabelMeta[];
  customFields?: CustomField[];
  savedViews?: SavedView[];
  recurring?: Recurring[];
  trash?: TrashItem[];
  goals?: Goal[];
  automations?: Automation[];
  pageTemplates?: PageTemplateRecord[];
  /** When the inbox was last opened. */
  inboxReadAt?: string | null;
}

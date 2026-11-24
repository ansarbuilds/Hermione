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
}

export interface Status {
  id: string;
  key: string;
  name: string;
  category: StatusCategory;
  position: number;
}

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
}

export interface Comment {
  id: string;
  authorId: string;
  body: string;
  createdAt: string;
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
  rank: number;
  dueOn: string | null;
  labels: string[];
  comments: Comment[];
  createdAt: string;
  updatedAt: string;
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
}

export interface Workspace {
  id: string;
  slug: string;
  name: string;
  project: Project;
  workflow: Workflow;
  users: User[];
  memberships: Membership[];
  sprint: Sprint | null;
  issues: Issue[];
  space: Space;
  pages: Page[];
}

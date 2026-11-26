import { type AnyPgColumn, boolean, date, index, integer, pgEnum, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

export const orgRoleEnum = pgEnum("org_role", ["owner", "admin", "member", "guest"]);
export const projectRoleEnum = pgEnum("project_role", ["admin", "contributor", "viewer"]);
export const projectTypeEnum = pgEnum("project_type", ["software", "business", "service"]);
export const issueTypeEnum = pgEnum("issue_type", ["epic", "story", "task", "bug", "subtask"]);
export const priorityEnum = pgEnum("priority", ["highest", "high", "medium", "low", "lowest"]);
export const statusCategoryEnum = pgEnum("status_category", ["todo", "in_progress", "done"]);
export const sprintStateEnum = pgEnum("sprint_state", ["future", "active", "closed"]);
export const pageStatusEnum = pgEnum("page_status", ["current", "archived"]);

function timestamps() {
  return {
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  };
}

export const users = pgTable("users", {
  id: uuid("id").primaryKey(),
  name: text("name").notNull(),
  handle: text("handle").notNull().unique(),
  email: text("email").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const organizations = pgTable("organizations", {
  id: uuid("id").primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  ...timestamps(),
});

export const organizationMembers = pgTable(
  "organization_members",
  {
    organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    role: orgRoleEnum("role").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.organizationId, table.userId] })],
);

export const projects = pgTable(
  "projects",
  {
    id: uuid("id").primaryKey(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    type: projectTypeEnum("type").notNull(),
    leadId: uuid("lead_id").references(() => users.id),
    ...timestamps(),
  },
  (table) => [uniqueIndex("projects_org_key_unique").on(table.organizationId, table.key)],
);

export const projectMembers = pgTable(
  "project_members",
  {
    projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    role: projectRoleEnum("role").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.projectId, table.userId] })],
);

export const workflows = pgTable("workflows", {
  id: uuid("id").primaryKey(),
  projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  isDefault: boolean("is_default").notNull().default(false),
  ...timestamps(),
});

export const statuses = pgTable(
  "statuses",
  {
    id: uuid("id").primaryKey(),
    workflowId: uuid("workflow_id").notNull().references(() => workflows.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    name: text("name").notNull(),
    category: statusCategoryEnum("category").notNull(),
    position: integer("position").notNull(),
  },
  (table) => [uniqueIndex("statuses_workflow_key_unique").on(table.workflowId, table.key)],
);

export const transitions = pgTable("transitions", {
  id: uuid("id").primaryKey(),
  workflowId: uuid("workflow_id").notNull().references(() => workflows.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  fromStatusId: uuid("from_status_id").notNull().references(() => statuses.id, { onDelete: "cascade" }),
  toStatusId: uuid("to_status_id").notNull().references(() => statuses.id, { onDelete: "cascade" }),
});

export const sprints = pgTable("sprints", {
  id: uuid("id").primaryKey(),
  projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  goal: text("goal").notNull().default(""),
  state: sprintStateEnum("state").notNull(),
  startsOn: date("starts_on").notNull(),
  endsOn: date("ends_on").notNull(),
  ...timestamps(),
});

export const labels = pgTable(
  "labels",
  {
    id: uuid("id").primaryKey(),
    projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    color: text("color"),
  },
  (table) => [uniqueIndex("labels_project_name_unique").on(table.projectId, table.name)],
);

export const issues = pgTable(
  "issues",
  {
    id: uuid("id").primaryKey(),
    projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    number: integer("number").notNull(),
    type: issueTypeEnum("type").notNull(),
    summary: text("summary").notNull(),
    description: text("description").notNull().default(""),
    statusId: uuid("status_id").notNull().references(() => statuses.id),
    priority: priorityEnum("priority").notNull(),
    reporterId: uuid("reporter_id").notNull().references(() => users.id),
    assigneeId: uuid("assignee_id").references(() => users.id, { onDelete: "set null" }),
    parentId: uuid("parent_id").references((): AnyPgColumn => issues.id, { onDelete: "set null" }),
    sprintId: uuid("sprint_id").references(() => sprints.id, { onDelete: "set null" }),
    storyPoints: integer("story_points"),
    /** A fractional rank (packages/domain/src/rank.ts); compare byte-wise (COLLATE "C"). */
    rank: text("rank").notNull(),
    dueOn: date("due_on"),
    ...timestamps(),
  },
  (table) => [
    uniqueIndex("issues_project_number_unique").on(table.projectId, table.number),
    index("issues_status_idx").on(table.statusId),
    index("issues_sprint_idx").on(table.sprintId),
    index("issues_parent_idx").on(table.parentId),
  ],
);

export const issueLabels = pgTable(
  "issue_labels",
  {
    issueId: uuid("issue_id").notNull().references(() => issues.id, { onDelete: "cascade" }),
    labelId: uuid("label_id").notNull().references(() => labels.id, { onDelete: "cascade" }),
  },
  (table) => [primaryKey({ columns: [table.issueId, table.labelId] })],
);

export const issueComments = pgTable("issue_comments", {
  id: uuid("id").primaryKey(),
  issueId: uuid("issue_id").notNull().references(() => issues.id, { onDelete: "cascade" }),
  authorId: uuid("author_id").notNull().references(() => users.id),
  body: text("body").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
});

export const issueWatchers = pgTable(
  "issue_watchers",
  {
    issueId: uuid("issue_id").notNull().references(() => issues.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  },
  (table) => [primaryKey({ columns: [table.issueId, table.userId] })],
);

export const boards = pgTable("boards", {
  id: uuid("id").primaryKey(),
  projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  ...timestamps(),
});

export const boardColumns = pgTable(
  "board_columns",
  {
    id: uuid("id").primaryKey(),
    boardId: uuid("board_id").notNull().references(() => boards.id, { onDelete: "cascade" }),
    statusId: uuid("status_id").notNull().references(() => statuses.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    position: integer("position").notNull(),
    wipLimit: integer("wip_limit"),
  },
  (table) => [uniqueIndex("board_columns_board_position_unique").on(table.boardId, table.position)],
);

export const spaces = pgTable(
  "spaces",
  {
    id: uuid("id").primaryKey(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "set null" }),
    key: text("key").notNull(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    ...timestamps(),
  },
  (table) => [uniqueIndex("spaces_org_key_unique").on(table.organizationId, table.key)],
);

export const pages = pgTable(
  "pages",
  {
    id: uuid("id").primaryKey(),
    spaceId: uuid("space_id").notNull().references(() => spaces.id, { onDelete: "cascade" }),
    parentId: uuid("parent_id").references((): AnyPgColumn => pages.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    slug: text("slug").notNull(),
    body: text("body").notNull(),
    status: pageStatusEnum("status").notNull().default("current"),
    position: integer("position").notNull().default(0),
    authorId: uuid("author_id").notNull().references(() => users.id),
    ...timestamps(),
  },
  (table) => [
    uniqueIndex("pages_space_slug_unique").on(table.spaceId, table.slug),
    index("pages_parent_idx").on(table.parentId),
  ],
);

export const pageVersions = pgTable(
  "page_versions",
  {
    pageId: uuid("page_id").notNull().references(() => pages.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    authorId: uuid("author_id").notNull().references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.pageId, table.version] })],
);

export const pageComments = pgTable("page_comments", {
  id: uuid("id").primaryKey(),
  pageId: uuid("page_id").notNull().references(() => pages.id, { onDelete: "cascade" }),
  authorId: uuid("author_id").notNull().references(() => users.id),
  body: text("body").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
});

export const activityEvents = pgTable("activity_events", {
  id: uuid("id").primaryKey(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  actorId: uuid("actor_id").references(() => users.id),
  action: text("action").notNull(),
  objectType: text("object_type").notNull(),
  objectId: uuid("object_id").notNull(),
  summary: text("summary").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

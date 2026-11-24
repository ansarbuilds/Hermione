import { and, eq, inArray } from "drizzle-orm";
import type { Comment, Issue, Membership, Page, User, Workspace } from "@hermione/domain";
import { getDb } from "./client";
import {
  issueComments,
  issueLabels,
  issues,
  labels,
  organizationMembers,
  organizations,
  pageComments,
  pages,
  projectMembers,
  projects,
  spaces,
  sprints,
  statuses,
  users,
  workflows,
} from "./schema";

function stamp(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function day(value: Date | string | null): string | null {
  if (value === null) return null;
  if (typeof value === "string") return value.slice(0, 10);
  return value.toISOString().slice(0, 10);
}

export async function loadWorkspace(slug: string): Promise<Workspace | null> {
  const db = getDb();
  const [organization] = await db.select().from(organizations).where(eq(organizations.slug, slug)).limit(1);
  if (!organization) return null;

  const [project] = await db.select().from(projects).where(eq(projects.organizationId, organization.id)).limit(1);
  if (!project) return null;

  const memberRows = await db
    .select()
    .from(organizationMembers)
    .where(eq(organizationMembers.organizationId, organization.id));
  const projectMemberRows = await db.select().from(projectMembers).where(eq(projectMembers.projectId, project.id));
  const userIds = memberRows.map((member) => member.userId);
  const userRows = userIds.length === 0 ? [] : await db.select().from(users).where(inArray(users.id, userIds));

  const [workflow] = await db.select().from(workflows).where(eq(workflows.projectId, project.id)).limit(1);
  if (!workflow) throw new Error(`Project ${project.key} has no workflow.`);
  const statusRows = await db.select().from(statuses).where(eq(statuses.workflowId, workflow.id));

  const [sprintRow] = await db
    .select()
    .from(sprints)
    .where(and(eq(sprints.projectId, project.id), eq(sprints.state, "active")))
    .limit(1);

  const issueRows = await db.select().from(issues).where(eq(issues.projectId, project.id));
  const issueIds = issueRows.map((issue) => issue.id);
  const labelJoin =
    issueIds.length === 0
      ? []
      : await db
          .select({ issueId: issueLabels.issueId, name: labels.name })
          .from(issueLabels)
          .innerJoin(labels, eq(labels.id, issueLabels.labelId))
          .where(inArray(issueLabels.issueId, issueIds));
  const commentRows =
    issueIds.length === 0
      ? []
      : await db.select().from(issueComments).where(inArray(issueComments.issueId, issueIds));

  const [space] = await db.select().from(spaces).where(eq(spaces.organizationId, organization.id)).limit(1);
  if (!space) throw new Error(`Workspace ${slug} has no space.`);
  const pageRows = await db.select().from(pages).where(eq(pages.spaceId, space.id));
  const pageIds = pageRows.map((page) => page.id);
  const pageCommentRows =
    pageIds.length === 0 ? [] : await db.select().from(pageComments).where(inArray(pageComments.pageId, pageIds));

  const labelsByIssue = new Map<string, string[]>();
  for (const row of labelJoin) {
    const list = labelsByIssue.get(row.issueId) ?? [];
    list.push(row.name);
    labelsByIssue.set(row.issueId, list);
  }

  const commentsByIssue = new Map<string, Comment[]>();
  for (const row of commentRows) {
    const list = commentsByIssue.get(row.issueId) ?? [];
    list.push({
      id: row.id,
      authorId: row.authorId,
      body: row.body,
      createdAt: stamp(row.createdAt),
    });
    commentsByIssue.set(row.issueId, list);
  }
  for (const list of commentsByIssue.values()) {
    list.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  const projectRoleByUser = new Map(projectMemberRows.map((member) => [member.userId, member.role]));
  const memberships: Membership[] = memberRows.map((member) => ({
    userId: member.userId,
    orgRole: member.role,
    projectRole: projectRoleByUser.get(member.userId) ?? "viewer",
  }));

  const mappedIssues: Issue[] = issueRows.map((issue) => ({
    id: issue.id,
    number: issue.number,
    key: `${project.key}-${issue.number}`,
    type: issue.type,
    summary: issue.summary,
    description: issue.description,
    statusId: issue.statusId,
    priority: issue.priority,
    reporterId: issue.reporterId,
    assigneeId: issue.assigneeId,
    parentId: issue.parentId,
    sprintId: issue.sprintId,
    storyPoints: issue.storyPoints,
    rank: issue.rank,
    dueOn: day(issue.dueOn),
    labels: (labelsByIssue.get(issue.id) ?? []).sort(),
    comments: commentsByIssue.get(issue.id) ?? [],
    createdAt: stamp(issue.createdAt),
    updatedAt: stamp(issue.updatedAt),
  }));

  const commentsByPage = new Map<string, Comment[]>();
  for (const row of pageCommentRows) {
    const list = commentsByPage.get(row.pageId) ?? [];
    list.push({
      id: row.id,
      authorId: row.authorId,
      body: row.body,
      createdAt: stamp(row.createdAt),
    });
    commentsByPage.set(row.pageId, list);
  }

  const mappedPages: Page[] = pageRows.map((page) => ({
    id: page.id,
    title: page.title,
    slug: page.slug,
    parentId: page.parentId,
    body: page.body,
    status: page.status,
    position: page.position,
    authorId: page.authorId,
    updatedAt: stamp(page.updatedAt),
    comments: (commentsByPage.get(page.id) ?? []).sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
  }));

  const mappedUsers: User[] = userRows
    .map((user) => ({
      id: user.id,
      name: user.name,
      handle: user.handle,
      email: user.email,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return {
    id: organization.id,
    slug: organization.slug,
    name: organization.name,
    project: {
      id: project.id,
      key: project.key,
      name: project.name,
      description: project.description,
      type: project.type,
    },
    workflow: {
      id: workflow.id,
      name: workflow.name,
      statuses: statusRows
        .map((status) => ({
          id: status.id,
          key: status.key,
          name: status.name,
          category: status.category,
          position: status.position,
        }))
        .sort((a, b) => a.position - b.position),
    },
    users: mappedUsers,
    memberships,
    sprint: sprintRow
      ? {
          id: sprintRow.id,
          name: sprintRow.name,
          goal: sprintRow.goal,
          state: sprintRow.state,
          startsOn: day(sprintRow.startsOn) ?? "",
          endsOn: day(sprintRow.endsOn) ?? "",
        }
      : null,
    issues: mappedIssues,
    space: {
      id: space.id,
      key: space.key,
      name: space.name,
      description: space.description,
    },
    pages: mappedPages,
  };
}

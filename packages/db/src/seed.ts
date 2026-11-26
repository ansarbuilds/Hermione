import { compareRank, demoWorkspace, defaultTransitions, type Issue, type Page } from "@hermione/domain";
import { sql } from "drizzle-orm";
import { createDatabase } from "./client";
import { databaseUrl } from "./config";
import {
  activityEvents,
  boardColumns,
  boards,
  issueComments,
  issueLabels,
  issueWatchers,
  issues,
  labels,
  organizationMembers,
  organizations,
  pageComments,
  pageVersions,
  pages,
  projectMembers,
  projects,
  spaces,
  sprints,
  statuses,
  transitions,
  users,
  workflows,
} from "./schema";

const workspace = demoWorkspace;
const founded = new Date("2026-11-17T15:00:00.000Z");

function depthOf(id: string, parentOf: Map<string, string | null>, seen = new Set<string>()): number {
  if (seen.has(id)) return 0;
  seen.add(id);
  const parentId = parentOf.get(id);
  if (!parentId) return 0;
  return 1 + depthOf(parentId, parentOf, seen);
}

function issuesInParentOrder(list: Issue[]): Issue[] {
  const parentOf = new Map(list.map((issue) => [issue.id, issue.parentId]));
  return [...list].sort(
    (a, b) => depthOf(a.id, parentOf) - depthOf(b.id, parentOf) || compareRank(a.rank, b.rank),
  );
}

function pagesInParentOrder(list: Page[]): Page[] {
  const parentOf = new Map(list.map((page) => [page.id, page.parentId]));
  return [...list].sort(
    (a, b) => depthOf(a.id, parentOf) - depthOf(b.id, parentOf) || a.position - b.position,
  );
}

function slotId(prefix: string, slot: number): string {
  return `${prefix}-${slot.toString(16).padStart(12, "0")}`;
}

async function main() {
  const { client, db } = createDatabase(databaseUrl());
  try {
    await db.execute(sql`
      TRUNCATE TABLE
        activity_events,
        page_comments,
        page_versions,
        pages,
        spaces,
        board_columns,
        boards,
        issue_watchers,
        issue_comments,
        issue_labels,
        issues,
        labels,
        sprints,
        transitions,
        statuses,
        workflows,
        project_members,
        projects,
        organization_members,
        organizations,
        users
      RESTART IDENTITY CASCADE
    `);

    await db.insert(users).values(
      workspace.users.map((user) => ({
        id: user.id,
        name: user.name,
        handle: user.handle,
        email: user.email,
        createdAt: founded,
      })),
    );

    await db.insert(organizations).values({
      id: workspace.id,
      name: workspace.name,
      slug: workspace.slug,
      createdAt: founded,
      updatedAt: founded,
    });

    await db.insert(organizationMembers).values(
      workspace.memberships.map((membership) => ({
        organizationId: workspace.id,
        userId: membership.userId,
        role: membership.orgRole,
        createdAt: founded,
      })),
    );

    const lead = workspace.memberships.find((membership) => membership.orgRole === "owner");
    await db.insert(projects).values({
      id: workspace.project.id,
      organizationId: workspace.id,
      key: workspace.project.key,
      name: workspace.project.name,
      description: workspace.project.description,
      type: workspace.project.type,
      leadId: lead?.userId,
      createdAt: founded,
      updatedAt: founded,
    });

    await db.insert(projectMembers).values(
      workspace.memberships.map((membership) => ({
        projectId: workspace.project.id,
        userId: membership.userId,
        role: membership.projectRole,
        createdAt: founded,
      })),
    );

    await db.insert(workflows).values({
      id: workspace.workflow.id,
      projectId: workspace.project.id,
      name: workspace.workflow.name,
      isDefault: true,
      createdAt: founded,
      updatedAt: founded,
    });

    await db.insert(statuses).values(
      workspace.workflow.statuses.map((status) => ({
        id: status.id,
        workflowId: workspace.workflow.id,
        key: status.key,
        name: status.name,
        category: status.category,
        position: status.position,
      })),
    );

    const statusByKey = new Map(workspace.workflow.statuses.map((status) => [status.key, status.id]));
    await db.insert(transitions).values(
      defaultTransitions.map((transition, index) => ({
        id: slotId("018fd000-0000-4000-8000", index + 1),
        workflowId: workspace.workflow.id,
        name: transition.name,
        fromStatusId: statusByKey.get(transition.from) ?? "",
        toStatusId: statusByKey.get(transition.to) ?? "",
      })),
    );

    if (workspace.sprint) {
      await db.insert(sprints).values({
        id: workspace.sprint.id,
        projectId: workspace.project.id,
        name: workspace.sprint.name,
        goal: workspace.sprint.goal,
        state: workspace.sprint.state,
        startsOn: workspace.sprint.startsOn,
        endsOn: workspace.sprint.endsOn,
        createdAt: founded,
        updatedAt: founded,
      });
    }

    const labelNames = [...new Set(workspace.issues.flatMap((issue) => issue.labels))].sort();
    const labelIdByName = new Map(labelNames.map((name, index) => [name, slotId("018fc000-0000-4000-8000", index + 1)]));
    if (labelNames.length > 0) {
      await db.insert(labels).values(
        labelNames.map((name) => ({
          id: labelIdByName.get(name) ?? "",
          projectId: workspace.project.id,
          name,
        })),
      );
    }

    await db.insert(issues).values(
      issuesInParentOrder(workspace.issues).map((issue) => ({
        id: issue.id,
        projectId: workspace.project.id,
        number: issue.number,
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
        dueOn: issue.dueOn,
        createdAt: new Date(issue.createdAt),
        updatedAt: new Date(issue.updatedAt),
      })),
    );

    const labelLinks = workspace.issues.flatMap((issue) =>
      issue.labels.map((name) => ({
        issueId: issue.id,
        labelId: labelIdByName.get(name) ?? "",
      })),
    );
    if (labelLinks.length > 0) await db.insert(issueLabels).values(labelLinks);

    const comments = workspace.issues.flatMap((issue) =>
      issue.comments.map((comment) => ({
        id: comment.id,
        issueId: issue.id,
        authorId: comment.authorId,
        body: comment.body,
        createdAt: new Date(comment.createdAt),
      })),
    );
    if (comments.length > 0) await db.insert(issueComments).values(comments);

    const seenWatchers = new Set<string>();
    const watchers = [];
    for (const issue of workspace.issues) {
      for (const userId of [issue.reporterId, issue.assigneeId]) {
        if (!userId) continue;
        const key = `${issue.id}:${userId}`;
        if (seenWatchers.has(key)) continue;
        seenWatchers.add(key);
        watchers.push({ issueId: issue.id, userId });
      }
    }
    if (watchers.length > 0) await db.insert(issueWatchers).values(watchers);

    const boardId = "018fa000-0000-4000-8000-000000000001";
    await db.insert(boards).values({
      id: boardId,
      projectId: workspace.project.id,
      name: "Foundation",
      createdAt: founded,
      updatedAt: founded,
    });
    await db.insert(boardColumns).values(
      workspace.workflow.statuses.map((status) => ({
        id: slotId("018fb000-0000-4000-8000", status.position + 1),
        boardId,
        statusId: status.id,
        name: status.name,
        position: status.position,
        wipLimit: null,
      })),
    );

    await db.insert(spaces).values({
      id: workspace.space.id,
      organizationId: workspace.id,
      projectId: workspace.project.id,
      key: workspace.space.key,
      name: workspace.space.name,
      description: workspace.space.description,
      createdAt: founded,
      updatedAt: founded,
    });

    const orderedPages = pagesInParentOrder(workspace.pages);
    await db.insert(pages).values(
      orderedPages.map((page) => ({
        id: page.id,
        spaceId: workspace.space.id,
        parentId: page.parentId,
        title: page.title,
        slug: page.slug,
        body: page.body,
        status: page.status,
        position: page.position,
        authorId: page.authorId,
        createdAt: new Date(page.updatedAt),
        updatedAt: new Date(page.updatedAt),
      })),
    );
    await db.insert(pageVersions).values(
      orderedPages.map((page) => ({
        pageId: page.id,
        version: 1,
        title: page.title,
        body: page.body,
        authorId: page.authorId,
        createdAt: new Date(page.updatedAt),
      })),
    );

    const notes = workspace.pages.flatMap((page) =>
      page.comments.map((comment) => ({
        id: comment.id,
        pageId: page.id,
        authorId: comment.authorId,
        body: comment.body,
        createdAt: new Date(comment.createdAt),
      })),
    );
    if (notes.length > 0) await db.insert(pageComments).values(notes);

    await db.insert(activityEvents).values({
      id: "018ff000-0000-4000-8000-000000000001",
      organizationId: workspace.id,
      actorId: lead?.userId,
      action: "workspace.seeded",
      objectType: "organization",
      objectId: workspace.id,
      summary: "Seeded the Hermione sample workspace.",
      createdAt: founded,
    });

    console.log(`Seeded ${workspace.slug}: ${workspace.issues.length} issues, ${workspace.pages.length} pages.`);
  } finally {
    await client.end({ timeout: 5 });
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});

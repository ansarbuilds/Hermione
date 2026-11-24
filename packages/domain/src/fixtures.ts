import { formatIssueKey } from "./keys";
import type { Comment, Issue, IssueType, Priority, Workspace } from "./types";
import { defaultSoftwareStatuses } from "./workflow";

const ids = {
  mina: "018f0000-0000-4000-8000-000000000001",
  jules: "018f0000-0000-4000-8000-000000000002",
  samir: "018f0000-0000-4000-8000-000000000003",
  priya: "018f0000-0000-4000-8000-000000000004",
  noah: "018f0000-0000-4000-8000-000000000005",
  org: "018f1000-0000-4000-8000-000000000001",
  project: "018f2000-0000-4000-8000-000000000001",
  workflow: "018f3000-0000-4000-8000-000000000001",
  statusTodo: "018f4000-0000-4000-8000-000000000001",
  statusProgress: "018f4000-0000-4000-8000-000000000002",
  statusReview: "018f4000-0000-4000-8000-000000000003",
  statusDone: "018f4000-0000-4000-8000-000000000004",
  sprint: "018f5000-0000-4000-8000-000000000001",
  space: "018f6000-0000-4000-8000-000000000001",
  pageStart: "018f7000-0000-4000-8000-000000000001",
  pagePrinciples: "018f7000-0000-4000-8000-000000000002",
  pageHandbook: "018f7000-0000-4000-8000-000000000003",
  pageWorkflow: "018f7000-0000-4000-8000-000000000004",
  issue1: "018f8000-0000-4000-8000-000000000001",
  issue2: "018f8000-0000-4000-8000-000000000002",
  issue3: "018f8000-0000-4000-8000-000000000003",
  issue4: "018f8000-0000-4000-8000-000000000004",
  issue5: "018f8000-0000-4000-8000-000000000005",
  issue6: "018f8000-0000-4000-8000-000000000006",
  issue7: "018f8000-0000-4000-8000-000000000007",
  issue8: "018f8000-0000-4000-8000-000000000008",
  issue9: "018f8000-0000-4000-8000-000000000009",
  issue10: "018f8000-0000-4000-8000-00000000000a",
  issue11: "018f8000-0000-4000-8000-00000000000b",
  issue12: "018f8000-0000-4000-8000-00000000000c",
};

const statusIds = [ids.statusTodo, ids.statusProgress, ids.statusReview, ids.statusDone];

type Draft = {
  id: string;
  number: number;
  type: IssueType;
  summary: string;
  description: string;
  statusId: string;
  priority: Priority;
  reporterId: string;
  assigneeId: string | null;
  rank: number;
  createdAt: string;
  updatedAt: string;
  storyPoints?: number | null;
  parentId?: string | null;
  sprintId?: string | null;
  dueOn?: string | null;
  labels?: string[];
  comments?: Comment[];
};

function issue(draft: Draft): Issue {
  return {
    storyPoints: null,
    parentId: null,
    sprintId: ids.sprint,
    dueOn: null,
    labels: [],
    comments: [],
    ...draft,
    key: formatIssueKey("HER", draft.number),
  };
}

export const demoWorkspace: Workspace = {
  id: ids.org,
  slug: "hermione",
  name: "Hermione",
  project: {
    id: ids.project,
    key: "HER",
    name: "Hermione",
    description: "Build the open-source workspace for issues, boards, sprints, and pages.",
    type: "software",
  },
  workflow: {
    id: ids.workflow,
    name: "Software default",
    statuses: defaultSoftwareStatuses.map((status, index) => ({
      id: statusIds[index] ?? ids.statusTodo,
      key: status.key,
      name: status.name,
      category: status.category,
      position: status.position,
    })),
  },
  users: [
    { id: ids.mina, name: "Mina Calder", handle: "mina", email: "mina@hermione.dev" },
    { id: ids.jules, name: "Jules Okonkwo", handle: "jules", email: "jules@hermione.dev" },
    { id: ids.samir, name: "Samir Rahman", handle: "samir", email: "samir@hermione.dev" },
    { id: ids.priya, name: "Priya Nair", handle: "priya", email: "priya@hermione.dev" },
    { id: ids.noah, name: "Noah Berg", handle: "noah", email: "noah@hermione.dev" },
  ],
  memberships: [
    { userId: ids.mina, orgRole: "owner", projectRole: "admin" },
    { userId: ids.jules, orgRole: "admin", projectRole: "admin" },
    { userId: ids.samir, orgRole: "member", projectRole: "contributor" },
    { userId: ids.priya, orgRole: "member", projectRole: "contributor" },
    { userId: ids.noah, orgRole: "member", projectRole: "viewer" },
  ],
  sprint: {
    id: ids.sprint,
    name: "Foundation",
    goal: "Give the product a domain model, a database, and a workspace you can click through.",
    state: "active",
    startsOn: "2026-11-17",
    endsOn: "2026-11-28",
  },
  issues: [
    issue({
      id: ids.issue1,
      number: 1,
      type: "epic",
      summary: "Foundation of the workspace",
      description:
        "The foundation covers the domain model, the permission policy, the Postgres schema, and this sample workspace.\n\nAccounts, saved edits, and enforced transitions sit outside this epic.",
      statusId: ids.statusProgress,
      priority: "high",
      reporterId: ids.mina,
      assigneeId: ids.mina,
      rank: 10,
      storyPoints: 8,
      labels: ["foundation"],
      createdAt: "2026-11-17T15:00:00.000Z",
      updatedAt: "2026-11-24T15:00:00.000Z",
    }),
    issue({
      id: ids.issue2,
      number: 2,
      type: "story",
      summary: "Model an issue from key to labels",
      description:
        "An issue needs a stable key, a type, a status, a priority, an optional parent, and labels.\n\nThose types live in the domain package. The database schema mirrors them. This workspace is the shared fixture.",
      statusId: ids.statusReview,
      priority: "high",
      reporterId: ids.mina,
      assigneeId: ids.jules,
      parentId: ids.issue1,
      rank: 20,
      storyPoints: 5,
      labels: ["domain"],
      createdAt: "2026-11-18T15:00:00.000Z",
      updatedAt: "2026-11-22T15:00:00.000Z",
      comments: [
        {
          id: "018f9000-0000-4000-8000-000000000001",
          authorId: ids.samir,
          body: "Issue keys are `HER-2`. The formatter rejects a lowercase project key and a number below 1.",
          createdAt: "2026-11-21T11:00:00.000Z",
        },
      ],
    }),
    issue({
      id: ids.issue3,
      number: 3,
      type: "story",
      summary: "Kanban board for the active sprint",
      description:
        "The board is the active sprint, split into one column per status.\n\nMoves update this tab only. Saving a transition comes next, and it has to ask the permission policy first.",
      statusId: ids.statusProgress,
      priority: "high",
      reporterId: ids.mina,
      assigneeId: ids.mina,
      parentId: ids.issue1,
      rank: 30,
      storyPoints: 5,
      labels: ["board"],
      createdAt: "2026-11-18T16:00:00.000Z",
      updatedAt: "2026-11-23T18:40:00.000Z",
      comments: [
        {
          id: "018f9000-0000-4000-8000-000000000002",
          authorId: ids.jules,
          body: "Columns are statuses on the default workflow. Swimlanes and WIP limits can wait until a board has saved configuration.",
          createdAt: "2026-11-22T14:10:00.000Z",
        },
        {
          id: "018f9000-0000-4000-8000-000000000003",
          authorId: ids.mina,
          body: "Local moves are enough to judge the layout. Do not persist a transition until `can()` is in the write path.",
          createdAt: "2026-11-23T18:40:00.000Z",
        },
      ],
    }),
    issue({
      id: ids.issue4,
      number: 4,
      type: "subtask",
      summary: "Issue keys and rank",
      description:
        "Keys look like `HER-4`. The formatter rejects a short or lowercase project key and a number below 1. Rank is an integer so a later ordering pass can insert between items.",
      statusId: ids.statusDone,
      priority: "medium",
      reporterId: ids.mina,
      assigneeId: ids.samir,
      parentId: ids.issue2,
      rank: 40,
      storyPoints: 2,
      labels: ["domain"],
      createdAt: "2026-11-19T15:00:00.000Z",
      updatedAt: "2026-11-21T15:00:00.000Z",
    }),
    issue({
      id: ids.issue5,
      number: 5,
      type: "bug",
      summary: "A viewer can move a card",
      description:
        "The policy refuses `issue.transition` for a viewer. The board does not ask yet, because a move is still local React state.\n\nWhen a status change is saved, a viewer must not be able to make it.",
      statusId: ids.statusReview,
      priority: "high",
      reporterId: ids.priya,
      assigneeId: ids.priya,
      parentId: ids.issue1,
      rank: 50,
      storyPoints: 3,
      dueOn: "2026-11-26",
      labels: ["permissions"],
      createdAt: "2026-11-20T15:00:00.000Z",
      updatedAt: "2026-11-24T16:20:00.000Z",
      comments: [
        {
          id: "018f9000-0000-4000-8000-000000000004",
          authorId: ids.priya,
          body: "A viewer is refused `issue.transition` in the policy tests. The board never asks, because a move is still only React state.",
          createdAt: "2026-11-24T15:05:00.000Z",
        },
        {
          id: "018f9000-0000-4000-8000-000000000005",
          authorId: ids.noah,
          body: "I can reproduce the gap from the sample board. I should not be able to do that once status changes are saved.",
          createdAt: "2026-11-24T16:20:00.000Z",
        },
      ],
    }),
    issue({
      id: ids.issue6,
      number: 6,
      type: "story",
      summary: "Create and edit pages in the space",
      description:
        "Pages already render from the sample space. Still open: create, edit, reorder, and restrict a page.",
      statusId: ids.statusTodo,
      priority: "medium",
      reporterId: ids.jules,
      assigneeId: ids.jules,
      parentId: ids.issue1,
      sprintId: null,
      rank: 60,
      storyPoints: 5,
      labels: ["pages"],
      createdAt: "2026-11-20T16:00:00.000Z",
      updatedAt: "2026-11-20T16:00:00.000Z",
    }),
    issue({
      id: ids.issue7,
      number: 7,
      type: "task",
      summary: "Show page version history",
      description: "Every save should append a page version. The table exists. The history view does not.",
      statusId: ids.statusTodo,
      priority: "low",
      reporterId: ids.jules,
      assigneeId: ids.jules,
      parentId: ids.issue6,
      sprintId: null,
      rank: 70,
      storyPoints: 3,
      labels: ["pages"],
      createdAt: "2026-11-20T17:00:00.000Z",
      updatedAt: "2026-11-20T17:00:00.000Z",
    }),
    issue({
      id: ids.issue8,
      number: 8,
      type: "story",
      summary: "Enforce the permission matrix on writes",
      description:
        "`can()` is the first policy: organization role, then project role. The sample workspace does not enforce it on clicks yet.",
      statusId: ids.statusTodo,
      priority: "high",
      reporterId: ids.mina,
      assigneeId: ids.priya,
      parentId: ids.issue1,
      rank: 80,
      storyPoints: 5,
      labels: ["permissions"],
      createdAt: "2026-11-21T15:00:00.000Z",
      updatedAt: "2026-11-21T15:00:00.000Z",
    }),
    issue({
      id: ids.issue9,
      number: 9,
      type: "task",
      summary: "Postgres schema and sample seed",
      description:
        "The Drizzle schema covers issues, workflows, sprints, boards, spaces, and pages. The seed loads this workspace into Postgres.",
      statusId: ids.statusDone,
      priority: "medium",
      reporterId: ids.mina,
      assigneeId: ids.samir,
      parentId: ids.issue1,
      rank: 90,
      storyPoints: 3,
      labels: ["data"],
      createdAt: "2026-11-19T18:00:00.000Z",
      updatedAt: "2026-11-24T17:00:00.000Z",
    }),
    issue({
      id: ids.issue10,
      number: 10,
      type: "story",
      summary: "Search issues and pages",
      description:
        "Find an issue or a page by words in the summary, description, title, and body. Postgres full text is enough for the first search.",
      statusId: ids.statusTodo,
      priority: "medium",
      reporterId: ids.samir,
      assigneeId: ids.samir,
      sprintId: null,
      rank: 100,
      storyPoints: 8,
      labels: ["search"],
      createdAt: "2026-11-22T15:00:00.000Z",
      updatedAt: "2026-11-22T15:00:00.000Z",
    }),
    issue({
      id: ids.issue11,
      number: 11,
      type: "story",
      summary: "Plan a sprint and read its outcome",
      description:
        "Start a sprint from the backlog, finish it, and show how much landed. Estimation already has a story-point field.",
      statusId: ids.statusTodo,
      priority: "medium",
      reporterId: ids.mina,
      assigneeId: ids.mina,
      parentId: ids.issue1,
      sprintId: null,
      rank: 110,
      storyPoints: 5,
      labels: ["agile"],
      createdAt: "2026-11-22T16:00:00.000Z",
      updatedAt: "2026-11-22T16:00:00.000Z",
    }),
    issue({
      id: ids.issue12,
      number: 12,
      type: "task",
      summary: "Thread comments on a page",
      description:
        "Page comments exist in the schema and on the workflow note. Threads, resolve, and inline anchors are still open.",
      statusId: ids.statusTodo,
      priority: "low",
      reporterId: ids.priya,
      assigneeId: ids.priya,
      parentId: ids.issue6,
      sprintId: null,
      rank: 120,
      storyPoints: 2,
      labels: ["pages"],
      createdAt: "2026-11-23T15:00:00.000Z",
      updatedAt: "2026-11-23T15:00:00.000Z",
    }),
  ],
  space: {
    id: ids.space,
    key: "HAND",
    name: "Handbook",
    description: "The notes that explain how Hermione is built.",
  },
  pages: [
    {
      id: ids.pageStart,
      title: "Getting started",
      slug: "getting-started",
      parentId: null,
      status: "current",
      position: 0,
      authorId: ids.mina,
      updatedAt: "2026-11-24T15:00:00.000Z",
      comments: [],
      body: `This is the sample workspace. It exists so Hermione has a shape you can walk through while saved edits are still being built.

## Try this

- Open the board and move a card. The change stays in this browser tab.
- Open an issue and read the description and comments.
- Use the page tree to move from this note to the engineering handbook.

The same sample world is the fixture in the domain package and the seed for Postgres.`,
    },
    {
      id: ids.pagePrinciples,
      title: "Product principles",
      slug: "product-principles",
      parentId: null,
      status: "current",
      position: 1,
      authorId: ids.mina,
      updatedAt: "2026-11-24T15:10:00.000Z",
      comments: [],
      body: `## Work and the reason for it stay together

An issue says what is changing. A page says why the system works that way. Hermione keeps both in one workspace.

## Rules live in the domain

A status, a permission, and an issue key are TypeScript. The interface and the database follow that model.

## The workflows are familiar, the code is ours

Projects, issues, sprints, boards, spaces, and pages are the workflows teams already use. Hermione implements them in original code.`,
    },
    {
      id: ids.pageHandbook,
      title: "Engineering handbook",
      slug: "engineering-handbook",
      parentId: null,
      status: "current",
      position: 2,
      authorId: ids.jules,
      updatedAt: "2026-11-24T15:20:00.000Z",
      comments: [],
      body: `## Where the code lives

- \`apps/web\` is the interface.
- \`packages/domain\` holds types, permissions, and this sample workspace.
- \`packages/db\` holds the Postgres schema and the seed.
- \`docs/parity.md\` is the capability list.

## How a change should land

Pick a row in the capability list. Extend the domain or the schema first, then show it in the interface. Add a test when the behavior is a rule.`,
    },
    {
      id: ids.pageWorkflow,
      title: "Workflow notes",
      slug: "workflow-notes",
      parentId: ids.pageHandbook,
      status: "current",
      position: 0,
      authorId: ids.jules,
      updatedAt: "2026-11-24T15:30:00.000Z",
      comments: [
        {
          id: "018fe000-0000-4000-8000-000000000001",
          authorId: ids.mina,
          body: "When the engine lands, a move should be a named transition, and a viewer should fail `issue.transition` before anything is written.",
          createdAt: "2026-11-24T16:00:00.000Z",
        },
      ],
      body: `A software project starts with four statuses.

- **To do** is a to-do status.
- **In progress** and **In review** are in-progress statuses.
- **Done** is a done status.

The board renders one column per status. Transitions are stored on the workflow. The engine that will enforce them is still ahead. Today a card can move to any column.`,
    },
  ],
};

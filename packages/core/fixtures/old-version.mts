// Writes a data folder with one old version of Hermione's own store code.
// Run by make-upgrade-fixtures.sh: tsx old-version.mts <old checkout> <step>, with HERMIONE_HOME (or the cwd) as the folder.
import path from "node:path";

const [root, step] = process.argv.slice(2) as [string, string];
const lib = (name: string) => import(path.join(root, "apps/web/lib", name));
const { demoWorkspace } = (await import(path.join(root, "packages/domain/src/index.ts"))) as any;

const slug = "hermione";
const issue2 = demoWorkspace.issues[1];
const issue3 = demoWorkspace.issues[2];
const done = demoWorkspace.workflow.statuses.find((s: any) => s.category === "done").id;
const page = demoWorkspace.pages[0];

function newIssue(workspace: any, summary: string) {
  const number = Math.max(...workspace.issues.map((i: any) => i.number)) + 1;
  return {
    ...workspace.issues[3],
    id: `0190a000-0000-4000-8000-${String(number).padStart(12, "0")}`,
    number,
    key: `${workspace.project.key}-${number}`,
    summary,
    description: `Written by ${step}.`,
    comments: [],
    createdAt: "2026-11-20T10:00:00.000Z",
    updatedAt: "2026-11-20T10:00:00.000Z",
  };
}

if (step === "moves") {
  const { saveBoardMove } = await lib("board-store.ts");
  await saveBoardMove(slug, issue3.id, done);
}

if (step === "v1") {
  const store = await lib("local-store.ts");
  await store.saveIssue(slug, { ...issue2, summary: "Model an issue (edited in v1)", updatedAt: "2026-11-20T09:00:00.000Z" });
  await store.saveIssue(slug, newIssue(demoWorkspace, "An issue created in v1"));
  await store.savePage(slug, { ...page, body: `${page.body}\n\nAdded in v1.`, updatedAt: "2026-11-20T09:30:00.000Z" }, page);
}

if (step.startsWith("v2") || step === "v0.2.0") {
  const store = await lib("local-store.ts");
  await store.rememberOpened(slug);
  const ws = (await store.readWorkspace(slug))!;
  await store.saveIssue(slug, { ...ws.issues[1], summary: `Model an issue (edited in ${step})` });
  await store.saveIssue(slug, newIssue(ws, `An issue created in ${step}`));
  const p = ws.pages[0];
  await store.savePage(slug, { ...p, body: `${p.body}\n\nAdded in ${step}.`, updatedAt: "2026-11-21T09:30:00.000Z" }, p);
  // A second workspace with an attachment and a custom field.
  const id = "0190b000-0000-4000-8000-000000000001";
  const other = {
    ...ws,
    id: "0190b000-0000-4000-8000-0000000000aa",
    slug: "side-project",
    name: "Side project",
    project: { ...ws.project, id: "0190b000-0000-4000-8000-0000000000ab", key: "SIDE", name: "Side project" },
    customFields: [{ id: "0190b000-0000-4000-8000-0000000000f1", name: "Area", type: "select", options: ["Web", "Mac"] }],
    issues: [
      {
        ...ws.issues[0],
        id: "0190b000-0000-4000-8000-0000000000c1",
        number: 1,
        key: "SIDE-1",
        summary: "First side issue",
        parentId: null,
        sprintId: null,
        comments: [],
        customFields: { "0190b000-0000-4000-8000-0000000000f1": "Mac" },
        attachments: [
          { id, name: "notes.txt", size: 5, contentType: "text/plain", addedAt: "2026-11-21T10:00:00.000Z", authorId: ws.issues[0].reporterId },
        ],
      },
    ],
    pages: [],
    sprint: null,
    sprints: [],
  };
  await store.createWorkspace(other);
  await store.saveAttachmentFile(id, new TextEncoder().encode("hello"));
  if (store.stepHistory) {
    // Undo one change, so both undo and redo stacks have something in them.
    await store.saveIssue(slug, { ...ws.issues[2], summary: "Undone in a moment" });
    await store.stepHistory(slug, "undo");
  }
  if (store.saveProfile) {
    await store.saveProfile({ name: "Test Person", handle: "test", role: "engineer", focus: ["issues"], setupAt: "2026-11-21T08:00:00.000Z" });
  }
  if (store.saveAssistantConfig) {
    await store.saveAssistantConfig({ ...store.defaultAssistant, provider: "local", model: "qwen" });
  }
  if (store.saveLicense) await store.saveLicense("HERMIONE-FIXTURE-NOT-A-REAL-KEY");
}
console.log("ok", step);

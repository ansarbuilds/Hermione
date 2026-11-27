import { test } from "node:test";
import assert from "node:assert/strict";
import type { Workspace } from "@hermione/domain";
import { markdownExport } from "./markdown-export";
import { crc32, zip } from "./zip";

const workspace = {
  name: "Hermione",
  slug: "her",
  project: { name: "Hermione" },
  users: [{ id: "u", name: "Mina" }],
  workflow: { statuses: [{ id: "s", name: "To do" }] },
  sprints: [],
  issues: [
    { id: "1", key: "HER-1", summary: "Login: fails/sometimes", type: "bug", statusId: "s", priority: "high", assigneeId: "u", reporterId: "u", storyPoints: 3, sprintId: null, parentId: null, dueOn: null, createdAt: "2026-11-01", updatedAt: "2026-11-02", labels: ["web"], description: "See [the plan](/w/her/pages/plan) and HER-2.", comments: [] },
    { id: "2", key: "HER-2", summary: "Child", type: "task", statusId: "s", priority: "low", assigneeId: null, reporterId: "u", storyPoints: null, sprintId: null, parentId: "1", dueOn: null, createdAt: "", updatedAt: "", labels: [], description: "", comments: [] },
  ],
  pages: [
    { id: "p", slug: "plan", title: "Plan", parentId: null, position: 0, body: "Fix HER-1 first.", status: "current", authorId: "u", updatedAt: "2026-11-03", comments: [], labels: ["roadmap"] },
    { id: "q", slug: "notes", title: "Notes", parentId: "p", position: 1, body: "", status: "current", authorId: "u", updatedAt: "", comments: [] },
  ],
} as unknown as Workspace;

test("pages nest as folders and issues carry their fields up top", () => {
  const files = new Map(markdownExport(workspace).map((file) => [file.path, file.data]));
  assert.ok(files.has("Hermione/Pages/Plan/Plan.md"));
  assert.ok(files.has("Hermione/Pages/Plan/Notes.md"));
  const bug = files.get("Hermione/Issues/HER-1 Login fails sometimes.md")!;
  assert.match(bug, /^---\nkey: HER-1\ntype: bug\nstatus: To do\npriority: high\nassignee: Mina/);
  assert.match(bug, /tags:\n {2}- web/);
  assert.match(bug, /\[\[Plan\|the plan\]\] and \[\[HER-2 Child\|HER-2\]\]/);
  assert.match(bug, /## Child issues\n\n- \[\[HER-2 Child\|HER-2\]\] Child/);
  assert.match(files.get("Hermione/Pages/Plan/Plan.md")!, /Fix \[\[HER-1 Login fails sometimes\|HER-1\]\] first/);
  assert.match(files.get("Hermione/Issues/HER-2 Child.md")!, /parent: "\[\[HER-1 Login fails sometimes\]\]"/);
});

test("the zip has every file, readable, with the right checksums", () => {
  assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
  const bytes = zip([{ path: "a/b.md", data: "hello" }, { path: "ç.md", data: "é" }]);
  const view = new DataView(bytes.buffer);
  const end = bytes.length - 22;
  assert.equal(view.getUint32(end, true), 0x06054b50);
  assert.equal(view.getUint16(end + 10, true), 2);
  const central = view.getUint32(end + 16, true);
  assert.equal(view.getUint32(central, true), 0x02014b50);
  const nameLength = view.getUint16(26, true);
  assert.equal(new TextDecoder().decode(bytes.slice(30, 30 + nameLength)), "a/b.md");
  assert.equal(new TextDecoder().decode(bytes.slice(30 + nameLength, 35 + nameLength)), "hello");
});

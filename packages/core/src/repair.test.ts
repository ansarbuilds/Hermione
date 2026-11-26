import assert from "node:assert/strict";
import test from "node:test";
import { demoWorkspace, normalizeWorkspace, type Workspace } from "@hermione/domain";
import { fromRecord, toRecord } from "./records";
import { repair } from "./repair";

const ws = (): Workspace => normalizeWorkspace(structuredClone(demoWorkspace));

test("a clean workspace comes through unchanged", () => {
  const before = ws();
  assert.deepEqual(repair(structuredClone(before)), {
    ...before,
    issues: before.issues.map((issue) => ({ ...issue, watcherIds: [...new Set(issue.watcherIds)] })),
  });
});

test("two issues with one number: the newer gets the next free number and key", () => {
  const w = ws();
  const [first, second] = w.issues;
  second!.number = first!.number;
  second!.createdAt = "2027-01-01T00:00:00.000Z";
  const top = Math.max(...w.issues.map((issue) => issue.number));
  const fixed = repair(w);
  const renamed = fixed.issues.find((issue) => issue.id === second!.id)!;
  assert.equal(fixed.issues.find((issue) => issue.id === first!.id)!.number, first!.number);
  assert.equal(renamed.number, top + 1);
  assert.equal(renamed.key, `${w.project.key}-${top + 1}`);
  assert.equal(new Set(fixed.issues.map((issue) => issue.number)).size, fixed.issues.length);
});

test("references to deleted things are cleared", () => {
  const w = ws();
  const issue = w.issues[0]!;
  Object.assign(issue, { statusId: "gone", parentId: "gone", sprintId: "gone", releaseId: "gone", links: [{ type: "blocks", issueId: "gone" }] });
  w.pages[1]!.parentId = "gone";
  const fixed = repair(w);
  const after = fixed.issues.find((item) => item.id === issue.id)!;
  assert.equal(after.statusId, w.workflow.statuses[0]!.id);
  assert.deepEqual([after.parentId, after.sprintId, after.releaseId, after.links], [null, null, null, []]);
  assert.equal(fixed.pages[1]!.parentId, null);
});

test("pages moved under each other on two devices: the loop is cut in one place", () => {
  const w = ws();
  const [a, b] = w.pages;
  a!.parentId = b!.id;
  b!.parentId = a!.id;
  const fixed = repair(w);
  const parents = fixed.pages.filter((page) => page.id === a!.id || page.id === b!.id).map((page) => page.parentId);
  assert.equal(parents.filter((parent) => parent === null).length, 1);
  const root = [a!.id, b!.id].sort()[0];
  assert.equal(fixed.pages.find((page) => page.id === root)!.parentId, null);
});

test("repeated labels and watchers collapse, and reading a record repairs it", () => {
  const w = ws();
  const issue = w.issues[0]!;
  issue.labels = ["ui", "ui", "api"];
  issue.watcherIds = [issue.reporterId, issue.reporterId];
  const read = fromRecord(toRecord(w)).issues.find((item) => item.id === issue.id)!;
  assert.deepEqual(read.labels, ["ui", "api"]);
  assert.deepEqual(read.watcherIds, [issue.reporterId]);
});

test("the outcome doesn't depend on the order issues arrive in", () => {
  const w = ws();
  w.issues[1]!.number = w.issues[0]!.number;
  w.issues[0]!.createdAt = w.issues[1]!.createdAt;
  const reversed = structuredClone(w);
  reversed.issues.reverse();
  const numbers = (x: Workspace) => Object.fromEntries(x.issues.map((issue) => [issue.id, issue.number]));
  assert.deepEqual(numbers(repair(reversed)), numbers(repair(structuredClone(w))));
});

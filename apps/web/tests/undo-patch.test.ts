import assert from "node:assert/strict";
import test from "node:test";
import { demoWorkspace, type Workspace } from "@hermione/domain";
import { applyPatch, makePatch, restore } from "../lib/undo-patch";

const base = (): Workspace => structuredClone(demoWorkspace);
const sortById = (w: Workspace) => ({ ...w, issues: [...w.issues].sort((a, b) => a.id.localeCompare(b.id)), pages: [...w.pages].sort((a, b) => a.id.localeCompare(b.id)) });

test("an edit, an add and a remove all undo exactly", () => {
  const before = base();
  const after = structuredClone(before);
  after.issues[0].summary = "Changed";
  after.issues.splice(1, 1);
  after.issues.push({ ...structuredClone(before.issues[2]), id: "new-one", number: 999, key: "X-999" });
  after.pages.pop();
  after.name = "Renamed";
  (after as Workspace).inboxReadAt = "2026-11-26T00:00:00.000Z";
  delete (before as Partial<Workspace>).inboxReadAt;
  const patch = makePatch(before, after);
  assert.equal(patch.issues.put.length, 2);
  assert.deepEqual(patch.issues.drop, ["new-one"]);
  assert.deepEqual(sortById(applyPatch(after, patch)), sortById(before));
});

test("a patch is small compared with the workspace", () => {
  const before = base();
  const after = structuredClone(before);
  after.issues[3].priority = "lowest";
  const patch = makePatch(before, after);
  assert.ok(JSON.stringify(patch).length < JSON.stringify(before).length / 5);
});

test("old whole-workspace entries still restore", () => {
  const before = base();
  assert.equal(restore(structuredClone(before), before), before);
});

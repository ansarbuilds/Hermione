import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { compareRank, demoWorkspace, isRank } from "@hermione/domain";

// The real store, in a folder of its own. dataDir is read when the module loads.
const home = mkdtempSync(path.join(tmpdir(), "hermione-store-"));
process.env.HERMIONE_HOME = home;

test("a v2 file with numbered ranks upgrades to v3 and keeps a copy", async () => {
  const v2 = structuredClone(demoWorkspace) as unknown as { issues: { id: string; rank: unknown }[] };
  // Reverse the sample's order with old-style numbers, to prove the order survives.
  v2.issues.forEach((issue, i) => (issue.rank = 1000 - i * 10.5));
  writeFileSync(
    path.join(home, "workspace.json"),
    JSON.stringify({ version: 2, revision: 4, workspaces: { hermione: v2 }, pageVersions: {}, order: ["hermione"], removed: [], lastOpened: null }),
  );
  const store = await import("../lib/local-store");
  const workspace = (await store.readWorkspace("hermione"))!;
  assert.ok(workspace.issues.every((issue) => isRank(issue.rank)));
  const order = [...workspace.issues].sort((a, b) => compareRank(a.rank, b.rank)).map((issue) => issue.id);
  assert.deepEqual(order, v2.issues.map((issue) => issue.id).reverse());

  await store.mutateWorkspace("hermione", (draft) => {
    draft.issues[0]!.summary = "Changed after the upgrade";
  });
  const saved = JSON.parse(readFileSync(path.join(home, "workspace.json"), "utf8"));
  assert.equal(saved.version, 3);
  assert.equal(saved.revision, 5);
  assert.equal(saved.workspaces.hermione.issues[workspace.issues[0]!.id].summary, "Changed after the upgrade");
  const backups = readdirSync(path.join(home, "backups"));
  const kept = backups.find((name) => name.startsWith("workspace-v2-"))!;
  assert.equal(JSON.parse(readFileSync(path.join(home, "backups", kept), "utf8")).version, 2);
  assert.deepEqual((await store.listBackups()).map((item) => item.name).filter((name) => name.startsWith("workspace-2")).length, 1);

  // Undo goes back through the same store.
  assert.equal(await store.stepHistory("hermione", "undo"), true);
  assert.notEqual((await store.readWorkspace("hermione"))!.issues[0]!.summary, "Changed after the upgrade");

  await store.saveAttachmentFile("file-1", new Uint8Array([1, 2, 3]));
  assert.deepEqual([...(await store.readAttachmentFile("file-1"))!], [1, 2, 3]);
  assert.equal(await store.readAttachmentFile("../workspace"), null);

  // An exported v3 file imports again.
  const exported = await store.exportStore();
  await store.importStore(JSON.parse(JSON.stringify(exported)));
  assert.equal((await store.readWorkspace("hermione"))!.issues.length, workspace.issues.length);
});

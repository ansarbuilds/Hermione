// Every data folder an older Hermione wrote must open in this one, unchanged
// until the first save, and keep a copy of the old file when that save comes.
// The folders in fixtures/upgrade/ were written by the old versions' own code
// (see fixtures/upgrade/README.md).
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import test, { mock } from "node:test";
import { compareRank, demoWorkspace, isRank, type Workspace } from "@hermione/domain";
import { createLibrary, MemoryStore } from "./index";

const fixtures = path.join(import.meta.dirname, "..", "fixtures", "upgrade");

// The fixtures were written on 2026-11-26 and hold that day's backup. Run as if
// it's still that day, so a later date doesn't add a second daily backup.
mock.timers.enable({ apis: ["Date"], now: new Date("2026-11-26T12:00:00.000Z") });

/** A fixture folder as the app sees it: "backups/x.json" is the document "backups/x", attachments are blobs. */
async function load(name: string) {
  const store = new MemoryStore();
  const root = path.join(fixtures, name);
  const walk = async (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const file = path.join(dir, entry);
      const relative = path.relative(root, file).split(path.sep).join("/");
      if (statSync(file).isDirectory()) await walk(file);
      else if (relative.startsWith("attachments/")) await store.writeBlob(entry, new Uint8Array(readFileSync(file)));
      else await store.write(relative.replace(/\.json$/, ""), readFileSync(file, "utf8"));
    }
  };
  await walk(root);
  return store;
}

async function snapshot(store: MemoryStore) {
  const docs: Record<string, string | null> = {};
  for (const name of await store.list("")) docs[name] = await store.read(name);
  return docs;
}

const fileVersion = (text: string | null) => {
  const parsed = JSON.parse(text ?? "null");
  return typeof parsed?.version === "number" ? parsed.version : 1;
};

const sample = demoWorkspace;
const done = sample.workflow.statuses.find((status) => status.category === "done")!.id;
const issue2 = sample.issues[1]!.id;
const issue3 = sample.issues[2]!.id;
const page1 = sample.pages[0]!.id;
const sideAttachment = "0190b000-0000-4000-8000-000000000001";

/** What each folder holds, checked through the current library. */
/** `undo: false` after a restore or an import, which clear undo history. */
type Options = { undo?: boolean };
const expectations: Record<string, (library: ReturnType<typeof createLibrary>, options?: Options) => Promise<void>> = {
  "v0-board-moves": async (library) => {
    const workspace = (await library.readWorkspace("hermione"))!;
    assert.equal(workspace.issues.find((issue) => issue.id === issue3)!.statusId, done);
  },
  v1: async (library) => {
    const workspace = (await library.readWorkspace("hermione"))!;
    assert.equal(workspace.issues.find((issue) => issue.id === issue3)!.statusId, done, "the board move from before v1");
    assert.equal(workspace.issues.find((issue) => issue.id === issue2)!.summary, "Model an issue (edited in v1)");
    assert.ok(workspace.issues.some((issue) => issue.summary === "An issue created in v1"));
    assert.match(workspace.pages.find((page) => page.id === page1)!.body, /Added in v1\./);
    assert.equal((await library.readPageVersions("hermione", page1)).length, 1);
  },
};

for (const label of ["v2-first", "v2-undo", "v2-0.2.0", "v2-last", "v3"]) {
  // v3 is v2-last after one save by the current code.
  const step = label === "v2-0.2.0" ? "v0.2.0" : label === "v3" ? "v2-last" : label;
  expectations[label] = async (library, { undo = true } = {}) => {
    const workspace = (await library.readWorkspace("hermione"))!;
    assert.equal(workspace.issues.find((issue) => issue.id === issue2)!.summary, `Model an issue (edited in ${step})`);
    assert.ok(workspace.issues.some((issue) => issue.summary === `An issue created in ${step}`));
    assert.match(workspace.pages.find((page) => page.id === page1)!.body, new RegExp(`Added in ${step.replace(".", "\\.")}\\.`));
    assert.equal((await library.readPageVersions("hermione", page1)).length, 1);
    assert.ok(workspace.issues.every((issue) => isRank(issue.rank)), "numbered ranks become text ranks");

    assert.deepEqual((await library.listWorkspaces()).map((item) => item.slug), ["hermione", "side-project"]);
    assert.equal(await library.lastOpenedWorkspace(), "side-project");
    const side = (await library.readWorkspace("side-project"))!;
    const field = side.customFields![0]!;
    assert.equal(side.issues[0]!.customFields![field.id], "Mac");
    assert.equal(side.issues[0]!.attachments![0]!.id, sideAttachment);
    assert.equal(new TextDecoder().decode((await library.readAttachmentFile(sideAttachment))!), "hello");
    assert.equal((await library.listBackups()).length, 1);

    if (label !== "v2-first" && undo) {
      // The last change was undone, so there is one step to redo.
      const depth = await library.undoDepthFor("hermione");
      assert.ok(depth.undo >= 3 && depth.redo === 1, JSON.stringify(depth));
    }
    if (label === "v2-0.2.0" || label === "v2-last" || label === "v3") {
      assert.equal((await library.readProfile())!.name, "Test Person");
      const owner = workspace.memberships.find((membership) => membership.orgRole === "owner")!.userId;
      assert.equal(workspace.users.find((user) => user.id === owner)!.name, "Test Person");
      assert.equal((await library.readAssistantConfig()).model, "qwen");
    }
    if (label === "v2-last" || label === "v3") assert.equal(await library.readLicense(), "HERMIONE-FIXTURE-NOT-A-REAL-KEY");
  };
}

const labels = readdirSync(fixtures).filter((name) => statSync(path.join(fixtures, name)).isDirectory());

test("every fixture folder has expectations", () => {
  assert.deepEqual(labels.sort(), Object.keys(expectations).sort());
});

for (const label of labels) {
  test(`${label}: opens, reads unchanged, and keeps the old file on the first save`, async () => {
    const store = await load(label);
    const before = await snapshot(store);
    const library = createLibrary(store);
    await expectations[label]!(library);
    const read = await library.exportStore();
    assert.deepEqual(await snapshot(store), before, "reading writes nothing");

    // The first save upgrades the file and keeps the old one beside it.
    const oldText = before.workspace ?? null;
    await library.rememberOpened((await library.lastOpenedWorkspace()) ?? "hermione");
    const after = await snapshot(store);
    const saved = JSON.parse(after.workspace!);
    assert.equal(saved.version, 3);
    if (oldText !== null && fileVersion(oldText) < 3) {
      const kept = Object.keys(after).find((name) => name.startsWith(`backups/workspace-v${fileVersion(oldText)}-`));
      assert.ok(kept, `a workspace-v${fileVersion(oldText)} backup in ${Object.keys(after).join(", ")}`);
      assert.equal(after[kept], oldText);
    }
    for (const [name, text] of Object.entries(before)) {
      if (name !== "workspace") assert.equal(after[name], text, `${name} is left as it was`);
    }

    // The saved file reads back as the same data, now and in a fresh library.
    const fresh = createLibrary(store);
    await expectations[label]!(fresh);
    const reread = await fresh.exportStore();
    assert.deepEqual(stripOpened(reread), stripOpened(read));
    for (const slug of Object.keys(read.workspaces)) {
      const order = (w: Workspace) => [...w.issues].sort((a, b) => compareRank(a.rank, b.rank)).map((issue) => issue.id);
      assert.deepEqual(order((await fresh.readWorkspace(slug))!), order((await library.readWorkspace(slug))!));
    }
  });

  if (label.startsWith("v2") || label === "v3") {
    test(`${label}: its daily backup restores, its export imports, and its undo steps work`, async () => {
      const store = await load(label);
      const library = createLibrary(store);
      if (label !== "v2-first") {
        // Older undo files hold whole workspaces; later ones hold patches. Both step.
        assert.equal(await library.stepHistory("hermione", "redo"), true);
        assert.equal((await library.readWorkspace("hermione"))!.issues.find((issue) => issue.id === issue3)!.summary, "Undone in a moment");
        assert.equal(await library.stepHistory("hermione", "undo"), true);
        assert.equal(await library.stepHistory("hermione", "undo"), true);
        // Two steps back: the redone summary, then the page edit.
        assert.doesNotMatch((await library.readWorkspace("hermione"))!.pages.find((page) => page.id === page1)!.body, /Added in/);
      }
      const [backup] = await library.listBackups();
      await library.restoreBackupFile(backup!.name);
      assert.equal(JSON.parse((await store.read("workspace"))!).version, 3);
      assert.ok((await store.list("backups/before-restore-")).length === 1);
      assert.equal(await store.read("undo"), null, "a restore clears undo history");

      // An old file used as an export: importing it into the same machine gives the same data back.
      // (An import replaces workspaces; profile, assistant and licence stay as they are.)
      const target = await load(label);
      const exported = JSON.parse((await target.read("workspace"))!);
      const other = createLibrary(target);
      const before = await target.read("workspace");
      await other.importStore(exported);
      await expectations[label]!(other, { undo: false });
      const kept = await target.list("backups/before-import-");
      assert.equal(kept.length, 1);
      assert.equal(await target.read(kept[0]!), before, "the data before the import is kept");
      assert.equal(await target.read("undo"), null, "an import clears undo history");
      await assert.rejects(other.importStore({ version: 9 }), /isn't a Hermione export/);
      assert.equal((await target.list("backups/before-import-")).length, 1, "a refused file changes nothing");
    });
  }
}

/** lastOpened and revision change on the save above; the rest must not. */
function stripOpened<T extends { lastOpened: unknown; revision: unknown }>(data: T) {
  return { ...data, lastOpened: null, revision: 0 };
}

// Restore drill (Q5): today's data, with every kind of record the app now
// writes, must come back exactly from a daily backup and from an export.
// CI runs this with the other core tests, so a backup that can't restore
// fails the build.
import assert from "node:assert/strict";
import test from "node:test";
import { createLibrary, MemoryStore } from "./index";
import { markdownExport } from "./markdown-export";
import { zip } from "./zip";

async function populated() {
  const store = new MemoryStore();
  const library = createLibrary(store);
  await library.commit("hermione", { type: "issue.create", fields: { summary: "Drill issue" }, triage: false, placement: "top" });
  const page = await library.commit("hermione", { type: "page.create", title: "Drill page", body: "# Heading\n\n/issues status:open\n\n- [ ] a task", parentId: null });
  await library.commit("hermione", { type: "page.meta", pageId: page.id, labels: ["drill"], private: true });
  await library.commit("hermione", { type: "pageTemplate.save", name: "Drill template", title: "From the drill", body: "Body" });
  return { store, library, pageId: page.id };
}

const strip = (data: Record<string, unknown>) => ({ ...data, lastOpened: undefined });

test("a daily backup restores today's data exactly, and keeps what it replaced", async () => {
  const { store, library, pageId } = await populated();
  const saved = await library.exportStore();
  const [backup] = await library.listBackups();
  assert.ok(backup, "saving makes a daily backup");
  // Make the backup hold exactly today's data, then change things after it.
  await store.write(`backups/${backup.name.slice(0, -".json".length)}`, JSON.stringify(saved));
  await library.commit("hermione", { type: "issue.create", fields: { summary: "After the backup" }, triage: false, placement: "top" });
  await library.commit("hermione", { type: "page.meta", pageId, labels: [] });

  await library.restoreBackupFile(backup.name);
  const restored = createLibrary(store);
  assert.deepEqual(strip(await restored.exportStore()), strip(saved));
  const workspace = (await restored.readWorkspace("hermione"))!;
  assert.ok(!workspace.issues.some((issue) => issue.summary === "After the backup"));
  const page = workspace.pages.find((item) => item.id === pageId)!;
  assert.deepEqual(page.labels, ["drill"]);
  assert.equal(page.private, true);
  assert.ok((workspace.pageTemplates ?? []).some((template) => template.name === "Drill template"));
  assert.equal((await store.list("backups/before-restore-")).length, 1, "the data before the restore is kept");
});

test("an export imports into a fresh data folder as the same data", async () => {
  const { library } = await populated();
  const exported = JSON.parse(JSON.stringify(await library.exportStore()));
  const fresh = createLibrary(new MemoryStore());
  await fresh.importStore(exported);
  const again = await fresh.exportStore();
  assert.deepEqual(again.workspaces, exported.workspaces);
  assert.deepEqual(again.pageVersions, exported.pageVersions);
  assert.deepEqual(again.order, exported.order);
});

test("the Markdown export of the same data is a readable zip", async () => {
  const { library } = await populated();
  const workspace = (await library.readWorkspace("hermione"))!;
  const files = markdownExport(workspace);
  assert.ok(files.some((file) => file.path.endsWith("Drill page.md") || file.data.includes("Drill page")));
  const bytes = zip(files);
  // A zip ends with its end-of-central-directory record.
  const tail = bytes.slice(-22);
  assert.equal(new DataView(tail.buffer, tail.byteOffset).getUint32(0, true), 0x06054b50);
});

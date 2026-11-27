import assert from "node:assert/strict";
import test from "node:test";
import { demoWorkspace, normalizeWorkspace } from "@hermione/domain";
import { fromRecord, isRecord, MemoryStore, toRecord } from "./index";
import { TauriStore } from "./stores/tauri";

test("a workspace survives the trip to a v3 record and back", () => {
  const workspace = normalizeWorkspace(structuredClone(demoWorkspace));
  const record = toRecord(workspace);
  assert.ok(isRecord(record));
  assert.ok(!isRecord(workspace));
  const issue = workspace.issues[0]!;
  assert.deepEqual(record.issues[issue.id], issue);
  assert.equal(record.memberships[workspace.memberships[0]!.userId]!.orgRole, workspace.memberships[0]!.orgRole);
  const back = fromRecord(JSON.parse(JSON.stringify(record)));
  assert.deepEqual(back, workspace);
});

test("records from two devices merge by id", () => {
  const workspace = normalizeWorkspace(structuredClone(demoWorkspace));
  const a = toRecord(workspace);
  const b = toRecord(workspace);
  a.issues.one = { ...workspace.issues[0]!, id: "one", number: 900, key: "HER-900" };
  b.issues.two = { ...workspace.issues[0]!, id: "two", number: 901, key: "HER-901" };
  const merged = fromRecord({ ...a, issues: { ...a.issues, ...b.issues } });
  assert.ok(merged.issues.some((issue) => issue.id === "one"));
  assert.ok(merged.issues.some((issue) => issue.id === "two"));
});

test("the memory store keeps documents and blobs, and refuses odd names", async () => {
  const store = new MemoryStore();
  assert.equal(await store.read("workspace"), null);
  await store.write("workspace", "{}");
  await store.write("backups/workspace-2026-11-26", "{}");
  assert.equal(await store.read("workspace"), "{}");
  assert.deepEqual(await store.list("backups/"), ["backups/workspace-2026-11-26"]);
  await store.writeBlob("file-1", new Uint8Array([1, 2, 3]));
  assert.deepEqual([...(await store.readBlob("file-1"))!], [1, 2, 3]);
  await assert.rejects(store.read("../secrets"), /valid document name/);
  await assert.rejects(store.readBlob("../x"), /valid attachment id/);
});

test("the Tauri store forwards calls to the Rust commands", async () => {
  const calls: unknown[][] = [];
  const fake = (name: string, answer: unknown = null) => async (...args: unknown[]) => {
    calls.push([name, ...args]);
    return answer as never;
  };
  const store = new TauriStore({
    storeRead: fake("read", "{}"),
    storeWrite: fake("write"),
    storeRemove: fake("remove"),
    storeList: fake("list", []),
    storeSize: fake("size", 2),
    storeReadBlob: fake("readBlob", [7, 8]),
    storeWriteBlob: fake("writeBlob"),
    storeRemoveBlob: fake("removeBlob"),
    syncFetchAttachment: fake("fetch", null),
  });
  await store.write("workspace", "{}");
  assert.equal(await store.read("workspace"), "{}");
  assert.deepEqual([...(await store.readBlob("a"))!], [7, 8]);
  await store.writeBlob("a", new Uint8Array([1]));
  assert.deepEqual(calls, [
    ["write", "workspace", "{}"],
    ["read", "workspace"],
    ["readBlob", "a"],
    ["writeBlob", "a", [1]],
  ]);
  await assert.rejects(store.write("../x", ""), /valid document name/);
});

test("the Tauri store fetches a synced attachment it doesn't have", async () => {
  let fetched = 0;
  const base = {
    storeRead: async () => null,
    storeWrite: async () => null,
    storeRemove: async () => null,
    storeList: async () => [],
    storeSize: async () => null,
    storeReadBlob: async () => null,
    storeWriteBlob: async () => null,
    storeRemoveBlob: async () => null,
  } as never as ConstructorParameters<typeof TauriStore>[0] & object;
  const synced = new TauriStore({ ...base, syncFetchAttachment: async () => (fetched++, [1, 2, 3]) as never });
  assert.deepEqual([...(await synced.readBlob("b"))!], [1, 2, 3]);
  assert.equal(fetched, 1);
  const offline = new TauriStore({ ...base, syncFetchAttachment: async () => Promise.reject(new Error("Sync isn't on.")) });
  assert.equal(await offline.readBlob("b"), null);
});

test("the library runs on any store: sample, commit, undo", async () => {
  const { createLibrary } = await import("./library");
  const library = createLibrary(new MemoryStore());
  const before = (await library.readWorkspace("hermione"))!;
  assert.ok(before.issues.length > 0);
  const { key } = await library.commit("hermione", { type: "issue.create", fields: { summary: "From a browser" } });
  const after = (await library.readWorkspace("hermione"))!;
  assert.equal(after.issues.find((issue) => issue.key === key)!.summary, "From a browser");
  assert.equal(await library.readRevision(), 1);
  assert.equal(await library.stepHistory("hermione", "undo"), true);
  assert.ok(!(await library.readWorkspace("hermione"))!.issues.some((issue) => issue.key === key));
});

test("undo history lists labelled steps and jumps back several at once", async () => {
  const { createLibrary } = await import("./library");
  const library = createLibrary(new MemoryStore());
  const start = (await library.readWorkspace("hermione"))!;
  const issue = start.issues[0]!;
  const done = start.workflow.statuses.find((status) => status.category === "done")!;
  await library.commit("hermione", { type: "issue.create", fields: { summary: "First" } });
  await library.commit("hermione", { type: "issue.move", issueId: issue.id, statusId: done.id });
  await library.commit("hermione", { type: "issue.create", fields: { summary: "Third" } });
  const history = await library.undoHistory("hermione");
  assert.deepEqual(history.undo.map((step) => step.label), ["Created “Third”", `Moved ${issue.key} to ${done.name}`, "Created “First”"]);
  assert.ok(history.undo.every((step) => step.at));
  assert.equal(await library.stepHistory("hermione", "undo", 2), true);
  const after = (await library.readWorkspace("hermione"))!;
  assert.ok(after.issues.some((item) => item.summary === "First"));
  assert.ok(!after.issues.some((item) => item.summary === "Third"));
  assert.equal(after.issues.find((item) => item.id === issue.id)!.statusId, issue.statusId);
  const later = await library.undoHistory("hermione");
  assert.deepEqual(later.redo.map((step) => step.label), [`Moved ${issue.key} to ${done.name}`, "Created “Third”"]);
  assert.equal(await library.stepHistory("hermione", "redo", 2), true);
  assert.ok((await library.readWorkspace("hermione"))!.issues.some((item) => item.summary === "Third"));
});

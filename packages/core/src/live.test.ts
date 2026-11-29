import assert from "node:assert/strict";
import test from "node:test";
import { createLibrary, createLive, MemoryStore } from "./index";

/** A memory store whose workspace saves can be held back or made to fail. */
class GatedStore extends MemoryStore {
  hold: Promise<void> | null = null;
  fail = false;
  override async write(name: string, text: string) {
    if (name === "workspace") {
      if (this.hold) await this.hold;
      if (this.fail) throw new Error("The disk is full.");
    }
    return super.write(name, text);
  }
}

async function setup() {
  const store = new GatedStore();
  const library = createLibrary(store);
  const live = createLive(library);
  const workspace = (await live.load("hermione"))!;
  assert.ok(workspace, "the sample workspace loads");
  return { store, library, live, workspace };
}

function gate(store: GatedStore) {
  let open!: () => void;
  store.hold = new Promise<void>((resolve) => (open = resolve));
  return () => {
    store.hold = null;
    open();
  };
}

test("a change shows before it is saved, and stays once it is", async () => {
  const { store, library, live, workspace } = await setup();
  const issue = workspace.issues[0]!;
  const release = gate(store);
  let renders = 0;
  live.subscribe(() => (renders += 1));
  const saving = live.commit("hermione", { type: "issue.update", issueIds: [issue.id], fields: { summary: "Shown at once" } });
  assert.equal(live.get("hermione")!.issues[0]!.summary, "Shown at once");
  assert.equal(live.saving(), 1);
  assert.ok(renders >= 1);
  assert.notEqual((await library.readWorkspace("hermione"))!.issues[0]!.summary, "Shown at once", "not saved yet");
  release();
  await saving;
  assert.equal(live.saving(), 0);
  assert.equal((await library.readWorkspace("hermione"))!.issues[0]!.summary, "Shown at once");
  assert.equal(live.get("hermione")!.issues[0]!.summary, "Shown at once");
});

test("a failed save rolls back only that change and passes the error on", async () => {
  const { store, live, workspace } = await setup();
  const [a, b] = workspace.issues;
  await live.commit("hermione", { type: "issue.update", issueIds: [a!.id], fields: { summary: "Kept" } });
  const release = gate(store);
  store.fail = true;
  const failing = live.commit("hermione", { type: "issue.update", issueIds: [b!.id], fields: { summary: "Lost" } });
  assert.equal(live.get("hermione")!.issues[1]!.summary, "Lost", "shown while saving");
  release();
  await assert.rejects(failing, /couldn't be saved, so it has been undone \(The disk is full\.\)/);
  const after = live.get("hermione")!;
  assert.equal(after.issues[0]!.summary, "Kept");
  assert.equal(after.issues[1]!.summary, b!.summary, "back to what is saved");
  assert.equal(live.saving(), 0);
});

test("a refused change throws at once and saves nothing", async () => {
  const { live } = await setup();
  const before = live.get("hermione");
  await assert.rejects(live.commit("hermione", { type: "issue.update", issueIds: ["no-such-issue"], fields: { summary: "x" } }));
  assert.deepEqual(live.get("hermione"), before);
});

test("a new issue has the same id and key on screen and on disk", async () => {
  const { store, library, live } = await setup();
  const release = gate(store);
  const saving = live.commit("hermione", { type: "issue.create", fields: { summary: "Fresh" } });
  const shownIssue = live.get("hermione")!.issues.find((issue) => issue.summary === "Fresh")!;
  assert.ok(shownIssue);
  release();
  const created = await saving;
  const savedIssue = (await library.readWorkspace("hermione"))!.issues.find((issue) => issue.summary === "Fresh")!;
  assert.equal(savedIssue.id, shownIssue.id);
  assert.equal(savedIssue.key, shownIssue.key);
  assert.equal(savedIssue.createdAt, shownIssue.createdAt);
  assert.equal(created.key, shownIssue.key);
});

test("quick changes in a row all show, and all save in order", async () => {
  const { store, library, live, workspace } = await setup();
  const issue = workspace.issues[0]!;
  const release = gate(store);
  const first = live.commit("hermione", { type: "issue.update", issueIds: [issue.id], fields: { summary: "One" } });
  const second = live.commit("hermione", { type: "issue.update", issueIds: [issue.id], fields: { priority: "lowest" } });
  const shownIssue = live.get("hermione")!.issues[0]!;
  assert.equal(shownIssue.summary, "One");
  assert.equal(shownIssue.priority, "lowest");
  release();
  await Promise.all([first, second]);
  const savedIssue = (await library.readWorkspace("hermione"))!.issues[0]!;
  assert.equal(savedIssue.summary, "One");
  assert.equal(savedIssue.priority, "lowest");
});

test("a save counts as running until it is read back, even for a workspace not on screen, and a refused one never counts", async () => {
  const store = new GatedStore();
  const library = createLibrary(store);
  const live = createLive(library);
  const issue = (await library.readWorkspace("hermione"))!.issues[0]!;
  const release = gate(store);
  const states: number[] = [];
  live.subscribe(() => states.push(live.saving()));
  // Not loaded: nothing to show yet, but leaving now would still drop the save.
  const saving = live.commit("hermione", { type: "issue.update", issueIds: [issue.id], fields: { summary: "Off screen" } });
  assert.equal(live.saving(), 1);
  release();
  await saving;
  assert.equal(live.saving(), 0);
  assert.equal(states.at(-1), 0, "listeners hear when saving is done");

  await live.load("hermione");
  await assert.rejects(live.commit("hermione", { type: "issue.update", issueIds: ["nope"], fields: { summary: "x" } }));
  assert.equal(live.saving(), 0);
});

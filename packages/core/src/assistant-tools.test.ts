import assert from "node:assert/strict";
import { test } from "node:test";
import { createLibrary, MemoryStore } from "./index";
import { execute, type AssistantIO, type ToolCall } from "./assistant/index";

async function setup() {
  const library = createLibrary(new MemoryStore());
  const io: AssistantIO = { read: library.readWorkspace, commit: library.commit, commitAll: library.commitAll };
  const read = async () => (await library.readWorkspace("hermione"))!;
  return { library, io, read };
}

const run = (io: AssistantIO, calls: ToolCall[], confirmed = false) => execute(io, "hermione", calls, confirmed, "test");

test("log work, watch, rank and clone", async () => {
  const { io, read } = await setup();
  const key = (await read()).issues[0]!.key;
  const logged = await run(io, [{ tool: "log_work", args: { key, time: "2h" } }]);
  assert.ok(logged.steps[0]!.ok, logged.steps[0]!.text);
  assert.equal((await read()).issues.find((issue) => issue.key === key)!.worklogs!.length > 0, true);
  const bad = await run(io, [{ tool: "log_work", args: { key, time: "a while" } }]);
  assert.equal(bad.steps[0]!.ok, false);
  assert.ok((await run(io, [{ tool: "watch_issue", args: { key, on: true } }])).steps[0]!.ok);
  const cloned = await run(io, [{ tool: "clone_issue", args: { key } }]);
  assert.ok(cloned.steps[0]!.ok, cloned.steps[0]!.text);
  assert.equal((await read()).issues.length, (await setup().then((s) => s.read())).issues.length + 1);
});

test("sprints, releases and labels from the assistant", async () => {
  const { io, read } = await setup();
  const workspace = await read();
  if ((workspace.sprints ?? []).some((sprint) => sprint.state === "active")) {
    const updated = await run(io, [{ tool: "update_sprint", args: { goal: "Ship sign-in" } }]);
    assert.ok(updated.steps[0]!.ok, updated.steps[0]!.text);
    assert.equal((await read()).sprints!.find((sprint) => sprint.state === "active")!.goal, "Ship sign-in");
  }
  const release = await run(io, [{ tool: "create_release", args: { name: "9.9" } }]);
  assert.ok(release.steps[0]!.ok, release.steps[0]!.text);
  assert.ok((await read()).releases!.some((item) => item.name === "9.9"));
  const label = await run(io, [{ tool: "create_label", args: { name: "security" } }]);
  assert.ok(label.steps[0]!.ok, label.steps[0]!.text);
});

test("pages: append a section, and turn bullets into issues after an OK", async () => {
  const { io, read } = await setup();
  const created = await run(io, [{ tool: "create_page", args: { title: "Launch list", body: "- [ ] Write the post\n- [ ] Record the film\n" } }]);
  assert.ok(created.steps[0]!.ok, created.steps[0]!.text);
  const appended = await run(io, [{ tool: "update_page", args: { title: "Launch list", heading: "Owners", append: "Priya runs it." } }]);
  assert.ok(appended.steps[0]!.ok, appended.steps[0]!.text);
  assert.match((await read()).pages.find((page) => page.title === "Launch list")!.body, /## Owners\n\nPriya runs it\./);
  const before = (await read()).issues.length;
  const waiting = await run(io, [{ tool: "issues_from_page", args: { title: "Launch list" } }]);
  assert.equal(waiting.needsConfirm.length, 1, "making several issues waits for an OK");
  const done = await run(io, [{ tool: "issues_from_page", args: { title: "Launch list" } }], true);
  assert.ok(done.steps[0]!.ok, done.steps[0]!.text);
  assert.equal((await read()).issues.length, before + 2);
});

test("one answer is one undo step, and it only undoes while nothing came after", async () => {
  const { library, io, read } = await setup();
  const [a, b] = (await read()).issues;
  const marker = await library.undoMarker("hermione");
  await run(io, [
    { tool: "update_issues", args: { keys: [a!.key], priority: "highest" } },
    { tool: "comment", args: { key: a!.key, text: "On it" } },
  ]);
  const folded = await library.foldUndoSince("hermione", marker, "Assistant: “test”");
  assert.ok(folded);
  assert.equal((await read()).issues.find((issue) => issue.key === a!.key)!.priority, "highest");
  // A later change, by hand: undoing the answer now would take back the wrong thing.
  await library.commit("hermione", { type: "issue.update", issueIds: [b!.id], fields: { priority: "lowest" } });
  assert.equal(await library.undoIfNewest("hermione", folded!), "later");
  await library.stepHistory("hermione", "undo");
  assert.equal(await library.undoIfNewest("hermione", folded!), "undone");
  const back = (await read()).issues.find((issue) => issue.key === a!.key)!;
  assert.equal(back.priority, a!.priority, "both changes of the answer came back at once");
  assert.equal(await library.undoIfNewest("hermione", folded!), "gone");
});

test("one answer's Undo never takes back what came before it, even after an old-style history step", async () => {
  const store = new MemoryStore();
  const library = createLibrary(store);
  const io: AssistantIO = { read: library.readWorkspace, commit: library.commit, commitAll: library.commitAll };
  const read = async () => (await library.readWorkspace("hermione"))!;
  const [a, b] = (await read()).issues;
  // A change by hand, saved by an older version: its undo step has no time on it.
  await library.commit("hermione", { type: "issue.update", issueIds: [b!.id], fields: { priority: "lowest" } });
  const stacks = JSON.parse((await store.read("undo"))!);
  for (const step of stacks.hermione.undo) delete step.at;
  await store.write("undo", JSON.stringify(stacks));

  const marker = await library.undoMarker("hermione");
  assert.ok(marker, "a history with steps always gives a marker");
  await run(io, [{ tool: "update_issues", args: { keys: [a!.key], priority: "highest" } }]);
  const folded = await library.foldUndoSince("hermione", marker, "Assistant: “test”");
  assert.ok(folded);
  assert.equal(await library.undoIfNewest("hermione", folded!), "undone");
  const now = await read();
  assert.equal(now.issues.find((issue) => issue.id === a!.id)!.priority, a!.priority, "the answer is undone");
  assert.equal(now.issues.find((issue) => issue.id === b!.id)!.priority, "lowest", "the earlier change by hand stays");
});

test("deleting all comments deletes only your own; restoring needs to say what", async () => {
  const { io, read } = await setup();
  const key = (await read()).issues[0]!.key;
  await run(io, [{ tool: "comment", args: { key, text: "one" } }, { tool: "comment", args: { key, text: "two" } }]);
  const mine = (await read()).issues[0]!.comments.length;
  const done = await run(io, [{ tool: "delete_comment", args: { key, all: true } }], true);
  assert.ok(done.steps[0]!.ok, done.steps[0]!.text);
  assert.ok((await read()).issues[0]!.comments.length <= mine - 2);

  await run(io, [{ tool: "delete_issues", args: { keys: [key] } }], true);
  const vague = await run(io, [{ tool: "restore_from_trash", args: {} }]);
  assert.equal(vague.steps[0]!.ok, false, "no arguments doesn't bring back the whole Trash");
  assert.ok((await run(io, [{ tool: "restore_from_trash", args: { keys: [key] } }])).steps[0]!.ok);
});

test("the model is told today's weekday and the dates of the week ahead", async () => {
  const { contextFor } = await import("./assistant/index");
  const { localDay } = await import("./recurring");
  const { library } = await setup();
  const w = (await library.readWorkspace("hermione"))!;
  const line = contextFor(w, null, null).split("\n")[0]!;
  const today = localDay();
  const weekday = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][new Date(`${today}T00:00:00Z`).getUTCDay()]!;
  assert.match(line, new RegExp(`Today: ${today} \\(${weekday}\\)\\. Next 7 days: \\w{3} \\d{4}-\\d\\d-\\d\\d(, \\w{3} \\d{4}-\\d\\d-\\d\\d){6}\\.`));
});

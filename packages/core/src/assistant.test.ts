import assert from "node:assert/strict";
import { test } from "node:test";
import { aiSetFields, createLibrary, MemoryStore } from "./index";
import { catchUp, execute, interpret, MAX_WRITES, releaseNotes, retro, review, statusUpdate, trainingRows, type AssistantIO, type ToolCall } from "./assistant/index";

async function setup() {
  const library = createLibrary(new MemoryStore());
  const workspace = (await library.readWorkspace("hermione"))!;
  assert.ok(workspace, "the sample workspace loads");
  const io: AssistantIO = { read: library.readWorkspace, commit: library.commit, commitAll: library.commitAll };
  return { library, workspace, io };
}

const ctx = { currentKey: "HER-3", statuses: ["To do", "In progress", "In review", "Done"] };

test("several changes from a model become a plan; one plain change runs", () => {
  const one: ToolCall[] = [{ tool: "update_issues", args: { keys: ["HER-1"], status: "Done" } }];
  assert.deepEqual(review(one, "model"), {});
  assert.deepEqual(review(one, "builtin"), {});
  const two: ToolCall[] = [...one, { tool: "comment", args: { key: "HER-1", text: "Shipped" } }];
  const plan = review(two, "model").plan!;
  assert.equal(plan.length, 2);
  assert.equal(plan[0]!.text, "HER-1: move to Done");
  assert.match(plan[1]!.text, /^Comment on HER-1/);
  assert.equal(review(two, "builtin").plan, undefined, "the built-in engine's two plain changes still run at once");
  const six = Array.from({ length: 6 }, (_, n): ToolCall => ({ tool: "update_issues", args: { keys: [`HER-${n + 1}`], priority: "high" } }));
  assert.equal(review(six, "builtin").plan?.length, 6);
  const many = Array.from({ length: MAX_WRITES + 1 }, (_, n): ToolCall => ({ tool: "archive_issues", args: { keys: [`HER-${n + 1}`] } }));
  assert.match(review(many, "model").refuse!, /at most 25/);
  // Reading doesn't count as changing.
  assert.deepEqual(review([{ tool: "search_issues", args: {} }, { tool: "summarize", args: {} }, ...one], "model"), {});
});

test("the built-in engine understands drafts and catching up", () => {
  assert.deepEqual(interpret("write the retro", ctx), [{ tool: "draft", args: { kind: "retro" } }]);
  assert.deepEqual(interpret("draft release notes for 1.2", ctx), [{ tool: "draft", args: { kind: "release_notes", release: "1.2" } }]);
  assert.deepEqual(interpret("write a status update for the team", ctx), [{ tool: "draft", args: { kind: "status_update" } }]);
  assert.deepEqual(interpret("catch me up on HER-5", ctx), [{ tool: "catch_up", args: { key: "HER-5", days: 7 } }]);
  assert.deepEqual(interpret("what happened since yesterday", ctx), [{ tool: "catch_up", args: { days: 1 } }]);
  assert.deepEqual(interpret("what changed on this", ctx), [{ tool: "catch_up", args: { key: "HER-3", days: 7 } }]);
});

test("drafts are made from the project's real data", async () => {
  const { workspace } = await setup();
  const today = new Date("2026-11-26T12:00:00Z");
  if ((workspace.sprints ?? []).length || workspace.sprint) {
    const draft = retro(workspace);
    assert.match(draft.title, /retro$/);
    assert.match(draft.body, /## What we finished/);
    assert.match(draft.body, /points done/);
  }
  const update = statusUpdate(workspace, today);
  assert.match(update.title, /^Status update/);
  for (const heading of ["Done this week", "In progress", "Blocked", "Overdue"]) assert.match(update.body, new RegExp(`## ${heading}`));
  const key = workspace.issues[0]!.key;
  assert.match(catchUp(workspace, key, 7, today), new RegExp(`\\*\\*${key}\\*\\*`));
  assert.match(catchUp(workspace, undefined, 7, today), /in the last 7 days in /i);
  assert.throws(() => catchUp(workspace, "NOPE-1", 7, today), /There's no NOPE-1/);
  if ((workspace.releases ?? []).length) assert.match(releaseNotes(workspace).title, /release notes$/);
  else assert.throws(() => releaseNotes(workspace), /no releases/);
});

test("the assistant's changes are marked with the request, until changed by hand", async () => {
  const { library, io, workspace } = await setup();
  const issue = workspace.issues.find((item) => item.priority !== "highest")!;
  const result = await execute(io, "hermione", [{ tool: "update_issues", args: { keys: [issue.key], priority: "highest" } }], false, "make it urgent");
  assert.equal(result.changes, 1);
  let after = (await library.readWorkspace("hermione"))!.issues.find((item) => item.id === issue.id)!;
  assert.equal(aiSetFields(after).get("priority")?.via, "the assistant: “make it urgent”");
  await library.commit("hermione", { type: "issue.update", issueIds: [issue.id], fields: { priority: "low" } });
  after = (await library.readWorkspace("hermione"))!.issues.find((item) => item.id === issue.id)!;
  assert.equal(aiSetFields(after).has("priority"), false, "a change by hand clears the mark");
});

test("a draft becomes a page and catch-up only reads", async () => {
  const { library, io } = await setup();
  const before = (await library.readWorkspace("hermione"))!.pages.length;
  const drafted = await execute(io, "hermione", [{ tool: "draft", args: { kind: "status_update" } }]);
  assert.equal(drafted.steps[0]!.ok, true, drafted.steps[0]!.text);
  assert.equal((await library.readWorkspace("hermione"))!.pages.length, before + 1);
  const read = await execute(io, "hermione", [{ tool: "catch_up", args: {} }]);
  assert.equal(read.changes, 0);
  assert.equal(read.steps[0]!.ok, true);
});

test("the action log keeps the last 200, marks undos, and exports only good examples", async () => {
  const { library } = await setup();
  const entry = (n: number, extra = {}) => ({
    id: `e${n}`,
    at: new Date(Date.UTC(2026, 10, 1, 0, n)).toISOString(),
    slug: "hermione",
    request: `request ${n}`,
    source: "model" as const,
    calls: [{ tool: "update_issues", args: { keys: ["HER-1"], status: "Done" } }],
    results: [{ ok: true, text: "Moved HER-1 to Done." }],
    changes: 1,
    ...extra,
  });
  for (let n = 0; n < 205; n++) await library.appendAssistantLog(entry(n, n >= 202 ? { context: "Project: Hermione", history: [{ role: "user", content: "hi" }] } : {}));
  let log = await library.readAssistantLog();
  assert.equal(log.length, 200);
  assert.equal(log[0]!.id, "e5");
  await library.markAssistantLogUndone("e203");
  log = await library.readAssistantLog();
  assert.equal(log.find((item) => item.id === "e203")!.undone, true);
  const rows = trainingRows(log).trim().split("\n").map((line) => JSON.parse(line));
  assert.deepEqual(rows.map((row) => row.messages.at(-2).content), ["request 202", "request 204"], "no context, or undone, is left out");
  const row = rows[0];
  assert.equal(row.messages[0].role, "system");
  assert.equal(row.messages[1].content, "hi");
  assert.equal(row.messages.at(-1).tool_calls[0].function.name, "update_issues");
  assert.ok(row.tools.some((tool: { function: { name: string } }) => tool.function.name === "draft"));
  await library.clearAssistantLog();
  assert.deepEqual(await library.readAssistantLog(), []);
});

test("triage suggests what issues like it had", async () => {
  const { suggestTriage } = await import("./triage");
  const { workspace } = await setup();
  const people = workspace.users.slice(0, 2);
  const base = workspace.issues[0]!;
  const like = (n: number, summary: string, labels: string[], assigneeId: string | null) => ({ ...base, id: `t${n}`, key: `T-${n}`, summary, description: "", labels, assigneeId, archived: false });
  const ws = {
    ...workspace,
    issues: [
      like(1, "Login fails with Google sign-in", ["auth"], people[0]!.id),
      like(2, "Google sign-in button misaligned on login", ["auth", "ui"], people[0]!.id),
      like(3, "Login session expires too soon", ["auth"], people[1]!.id),
      like(4, "Board columns overflow on small screens", ["ui"], people[1]!.id),
      like(5, "Export to CSV misses custom fields", ["export"], null),
    ],
  };
  const fresh = { id: "new", summary: "Google login crashes after sign-in", description: "", labels: [], assigneeId: null, priority: "medium" as const, type: "bug" as const };
  const found = suggestTriage(ws, fresh);
  assert.deepEqual(found.labels, ["auth"]);
  assert.equal(found.assigneeId, people[0]!.id);
  assert.equal(found.priority, "high");
  assert.ok(found.basis.includes("T-1"));
  const nothing = suggestTriage(ws, { ...fresh, summary: "Write the quarterly letter" });
  assert.deepEqual(nothing, { labels: [], assigneeId: null, priority: null, basis: [] });
});

test("quick add reads the shorthand and leaves the rest as the summary", async () => {
  const { parseQuickAdd } = await import("./quick-add");
  const users = [
    { id: "u1", name: "Sam Lee", handle: "sam", email: "" },
    { id: "u2", name: "Priya Patel", handle: "ppatel", email: "" },
  ];
  const wednesday = new Date(2026, 10, 25);
  assert.deepEqual(parseQuickAdd("Fix login tomorrow p1 @sam #web 3pts", { users }, "u9", wednesday), {
    summary: "Fix login",
    priority: "highest",
    assigneeId: "u1",
    labels: ["web"],
    storyPoints: 3,
    dueOn: "2026-11-26",
  });
  assert.deepEqual(parseQuickAdd("bug: checkout button does nothing !! @me due friday", { users }, "u9", wednesday), {
    summary: "Checkout button does nothing",
    type: "bug",
    priority: "high",
    assigneeId: "u9",
    dueOn: "2026-11-27",
  });
  assert.equal(parseQuickAdd("Email ops@example.com about @priya's request", { users }, null, wednesday).summary, "Email ops@example.com about @priya's request");
  assert.equal(parseQuickAdd("Ask @priya about #design tokens", { users }, null, wednesday).assigneeId, "u2", "first names work too");
  assert.deepEqual(parseQuickAdd("Plain words only", { users }, null, wednesday), { summary: "Plain words only" });
});

test("similar issues are found by shared rare words", async () => {
  const { similarIssues } = await import("./triage");
  const items = [
    { key: "A-1", summary: "Login fails on Safari" },
    { key: "A-2", summary: "Board columns overflow" },
    { key: "A-3", summary: "Safari login button misaligned" },
    { key: "A-4", summary: "Write release notes" },
  ];
  assert.deepEqual(similarIssues("login broken in safari", items).map((item) => item.key).sort(), ["A-1", "A-3"]);
  assert.deepEqual(similarIssues("update the roadmap", items), []);
});

test("captured issues wait in triage until accepted, snoozed or declined", async () => {
  const { triageQueue } = await import("./issues");
  const { library } = await setup();
  const make = (summary: string) => library.commit("hermione", { type: "issue.create", fields: { summary }, triage: true, placement: "top" });
  const off = await make("Captured while triage is off");
  assert.equal((await library.readWorkspace("hermione"))!.issues.find((issue) => issue.id === off.id)!.triage, undefined, "without the setting, capture goes straight to the backlog");
  await library.commit("hermione", { type: "project.triage", on: true });
  const a = await make("First capture");
  const b = await make("Second capture");
  const c = await make("Third capture");
  let ws = (await library.readWorkspace("hermione"))!;
  assert.deepEqual(triageQueue(ws).map((issue) => issue.id), [a.id, b.id, c.id]);
  const { backlogIssues } = await import("@hermione/domain");
  assert.ok(!backlogIssues(ws).some((issue) => issue.id === a.id), "triage items stay off the backlog");
  await library.commit("hermione", { type: "issue.triage", issueIds: [a.id], decision: "accept" });
  await library.commit("hermione", { type: "issue.triage", issueIds: [b.id], decision: "snooze", until: "2099-01-01" });
  await library.commit("hermione", { type: "issue.triage", issueIds: [c.id], decision: "decline" });
  ws = (await library.readWorkspace("hermione"))!;
  assert.deepEqual(triageQueue(ws), []);
  assert.ok(backlogIssues(ws).some((issue) => issue.id === a.id), "accepted reaches the backlog");
  assert.deepEqual(triageQueue(ws, "2099-01-01").map((issue) => issue.id), [b.id], "a snooze ends on its day");
  assert.equal(ws.issues.find((issue) => issue.id === c.id)!.archived, true);
});

test("recurring issues are made once per due day and move on", async () => {
  const { nextAfter } = await import("./recurring");
  assert.equal(nextAfter({ every: "weekday" }, "2026-11-27"), "2026-11-30", "Friday to Monday");
  assert.equal(nextAfter({ every: "month" }, "2026-01-31"), "2026-02-28");
  assert.equal(nextAfter({ every: "2weeks" }, "2026-11-26"), "2026-12-10");
  const { library } = await setup();
  await library.commit("hermione", { type: "recurring.save", rule: { summary: "Update dependencies", type: "task", priority: "low", assigneeId: null, labels: ["chore"], every: "week", next: "2026-11-23" } });
  assert.deepEqual(await library.commit("hermione", { type: "recurring.run", today: "2026-11-20" }), [], "not due yet");
  const made = await library.commit("hermione", { type: "recurring.run", today: "2026-12-08" });
  assert.equal(made.length, 1, "a long break makes one issue, not one per missed week");
  let ws = (await library.readWorkspace("hermione"))!;
  const issue = ws.issues.find((item) => item.key === made[0])!;
  assert.equal(issue.summary, "Update dependencies");
  assert.equal(issue.dueOn, "2026-12-07");
  assert.deepEqual(issue.labels, ["chore"]);
  assert.equal(ws.recurring![0]!.next, "2026-12-14");
  assert.deepEqual(await library.commit("hermione", { type: "recurring.run", today: "2026-12-08" }), [], "running again the same day makes nothing");
  // Another device ran the same day before syncing: its issue is there, so the day is skipped.
  await library.commit("hermione", { type: "recurring.save", rule: { ...ws.recurring![0]!, next: "2026-12-07" } });
  assert.deepEqual(await library.commit("hermione", { type: "recurring.run", today: "2026-12-08" }), []);
  ws = (await library.readWorkspace("hermione"))!;
  assert.equal(ws.recurring![0]!.next, "2026-12-14");
  await library.commit("hermione", { type: "recurring.delete", id: ws.recurring![0]!.id });
  assert.deepEqual((await library.readWorkspace("hermione"))!.recurring, []);
});

test("today lists your late, due and in-progress work first", async () => {
  const { todayFor } = await import("./today");
  const { workspace } = await setup();
  const me = workspace.users[0]!.id;
  const todo = workspace.workflow.statuses.find((status) => status.category === "todo")!.id;
  const doing = workspace.workflow.statuses.find((status) => status.category === "in_progress")!.id;
  const base = workspace.issues[0]!;
  const issue = (n: number, extra: object) => ({ ...base, id: `d${n}`, key: `D-${n}`, assigneeId: me, statusId: todo, dueOn: null, archived: false, triage: false, ...extra });
  const ws = { ...workspace, issues: [issue(1, {}), issue(2, { statusId: doing }), issue(3, { dueOn: "2026-11-27" }), issue(4, { dueOn: "2026-11-01" }), issue(5, { assigneeId: null })] };
  assert.deepEqual(todayFor(ws, me, "2026-11-27").map(({ issue, why }) => `${issue.key}:${why}`), ["D-4:late", "D-3:today", "D-2:doing", "D-1:"]);
});

test("the filter language", async () => {
  const { parseFilter, matchesFilter } = await import("./filter");
  const row = (extra: object) => ({ key: "H-1", summary: "Login page fails", type: "bug", statusName: "In review", priority: "high", assigneeId: "u1", assigneeName: "Sam Lee", labels: ["web"], dueOn: "2026-11-30", points: 3, done: false, sprintName: "Sprint 4", updatedAt: "2026-11-25T10:00:00Z", ...extra });
  const ctx = { meId: "u1", today: "2026-11-27", currentSprint: "Sprint 4", handles: { u1: "sam" } };
  const yes = (q: string, extra = {}) => matchesFilter(row(extra), parseFilter(q), ctx);
  assert.ok(yes("status:open assignee:me due<7d label:web"));
  assert.ok(yes("status:review @sam #web p2 type:bug sprint:current"));
  assert.ok(yes('"login page" points>2 updated<7d'));
  assert.ok(!yes("-label:web"));
  assert.ok(!yes("due<2d"));
  assert.ok(yes("is:late", { dueOn: "2026-11-20" }));
  assert.ok(!yes("is:late", { dueOn: "2026-11-20", done: true }));
  assert.ok(yes("assignee:none", { assigneeId: null, assigneeName: null }));
  assert.ok(yes("due:none sprint:none", { dueOn: null, sprintName: null }));
  assert.ok(!yes("logout"));
  assert.ok(yes("-logout"));
  assert.deepEqual(parseFilter("colour:red").problems.length, 1);
});

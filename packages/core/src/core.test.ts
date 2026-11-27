import assert from "node:assert/strict";
import test from "node:test";
import { demoWorkspace, normalizeWorkspace, type Workspace } from "@hermione/domain";
import { compareRank } from "@hermione/domain";
import { apply, context, CoreError, type Applied, type Ctx } from "./index";

const ws = (): Workspace => normalizeWorkspace(structuredClone(demoWorkspace));
const owner = demoWorkspace.memberships[0]!.userId;
const viewer = demoWorkspace.memberships.find((m) => m.projectRole === "viewer")!.userId;
let n = 0;
const ctx = (actor = owner): Ctx => context(actor, new Date("2026-11-26T12:00:00Z"), () => `id-${++n}`);
const status = (w: Workspace, key: string) => w.workflow.statuses.find((s) => s.key === key)!.id;

test("apply leaves the original untouched and returns a change record", () => {
  const before = ws();
  const snapshot = JSON.stringify(before);
  const out = apply(before, { type: "issue.create", fields: { summary: "  New thing  " } }, ctx());
  assert.equal(JSON.stringify(before), snapshot);
  const issue = out.workspace.issues.find((i) => i.id === out.result.id)!;
  assert.equal(issue.summary, "New thing");
  assert.equal(issue.key, out.result.key);
  assert.equal(out.record.type, "issue.create");
  assert.deepEqual(out.record.targets, [issue.id]);
  assert.equal(out.record.actorId, owner);
  assert.equal(out.record.at, "2026-11-26T12:00:00.000Z");
});

test("issue numbers keep counting up", () => {
  const w = ws();
  const top = Math.max(...w.issues.map((i) => i.number));
  const out = apply(w, { type: "issue.create", fields: { summary: "Next" } }, ctx());
  assert.equal(out.result.key, `${w.project.key}-${top + 1}`);
});

test("a board create lands in the active sprint at the bottom of its column", () => {
  const w = ws();
  const todo = status(w, "todo");
  const out = apply(w, { type: "issue.create", fields: { summary: "Card", statusId: todo }, placement: "board" }, ctx());
  const issue = out.workspace.issues.find((i) => i.id === out.result.id)!;
  assert.equal(issue.sprintId, w.sprint?.id ?? null);
  const column = out.workspace.issues.filter((i) => i.statusId === todo && i.sprintId === issue.sprintId && !i.archived);
  assert.equal([...column.map((i) => i.rank)].sort().at(-1), issue.rank);
});

test("viewers can't edit, but can comment", () => {
  const w = ws();
  const issue = w.issues[0]!;
  assert.throws(
    () => apply(w, { type: "issue.set", issueIds: [issue.id], field: "priority", value: "low" }, ctx(viewer)),
    (error: unknown) => error instanceof CoreError && error.code === "not_allowed",
  );
  const out = apply(w, { type: "comment.add", target: "issue", targetId: issue.id, body: "Looks good" }, ctx(viewer));
  assert.equal(out.workspace.issues[0]!.comments.at(-1)!.body, "Looks good");
  assert.ok(out.workspace.issues[0]!.watcherIds!.includes(viewer));
});

test("bad values are refused with a readable message", () => {
  const w = ws();
  const id = w.issues[0]!.id;
  assert.throws(() => apply(w, { type: "issue.set", issueIds: [id], field: "storyPoints", value: "3.5" }, ctx()), /whole number/);
  assert.throws(() => apply(w, { type: "issue.set", issueIds: [id], field: "summary", value: "   " }, ctx()), /Add a summary/);
  assert.throws(() => apply(w, { type: "issue.set", issueIds: [id], field: "parentId", value: id }, ctx()), /own parent/);
  assert.throws(() => apply(w, { type: "issue.update", issueIds: [id], fields: { dueOn: "next week" } }, ctx()), /valid date/);
  assert.throws(() => apply(w, { type: "issue.move", issueId: "nope", statusId: status(w, "done") }, ctx()), /no longer exists/);
});

test("editing records activity and makes the assignee a watcher", () => {
  const w = ws();
  const issue = w.issues.find((i) => i.assigneeId !== w.users[1]!.id)!;
  const out = apply(w, { type: "issue.set", issueIds: [issue.id], field: "assigneeId", value: w.users[1]!.id }, ctx());
  const after = out.workspace.issues.find((i) => i.id === issue.id)!;
  assert.equal(after.assigneeId, w.users[1]!.id);
  assert.ok(after.watcherIds!.includes(w.users[1]!.id));
  assert.equal(after.activity!.at(-1)!.field, "assigneeId");
  assert.equal(after.activity!.at(-1)!.to, w.users[1]!.name);
});

test("labels drop blanks and case repeats", () => {
  const w = ws();
  const id = w.issues[0]!.id;
  const out = apply(w, { type: "issue.set", issueIds: [id], field: "labels", value: "UI, ui, , Bug" }, ctx());
  assert.deepEqual(out.workspace.issues[0]!.labels, ["UI", "Bug"]);
});

test("moving a card between two others ranks it between them", () => {
  const w = ws();
  const done = status(w, "done");
  const sprint = w.sprint?.id ?? null;
  const column = w.issues.filter((i) => i.statusId === done && i.sprintId === sprint && !i.archived).sort((a, b) => compareRank(a.rank, b.rank));
  const mover = w.issues.find((i) => i.statusId !== done && i.sprintId === sprint && !i.archived)!;
  assert.ok(column.length >= 2, "fixture has two done cards in the sprint");
  const out = apply(w, { type: "issue.move", issueId: mover.id, statusId: done, beforeId: column[1]!.id }, ctx());
  const moved = out.workspace.issues.find((i) => i.id === mover.id)!;
  assert.equal(moved.statusId, done);
  assert.ok(moved.rank > column[0]!.rank && moved.rank < column[1]!.rank);
});

test("ranking follows the order shown", () => {
  const w = ws();
  const scope = w.issues.slice(0, 4).map((i) => i.id);
  const out = apply(w, { type: "issue.rank", issueId: scope[3]!, beforeId: scope[0]!, scope }, ctx());
  const order = [...out.workspace.issues].filter((i) => scope.includes(i.id)).sort((a, b) => compareRank(a.rank, b.rank)).map((i) => i.id);
  assert.deepEqual(order, [scope[3], scope[0], scope[1], scope[2]]);
});

test("deleting an issue unlinks it and frees its children", () => {
  const w = ws();
  const [a, b] = w.issues;
  let out: Applied = apply(w, { type: "link.add", issueId: a!.id, linkType: "blocks", otherId: b!.id }, ctx());
  assert.deepEqual(out.workspace.issues.find((i) => i.id === b!.id)!.links, [{ type: "is_blocked_by", issueId: a!.id }]);
  out = apply(out.workspace, { type: "issue.update", issueIds: [b!.id], fields: { parentId: a!.id } }, ctx());
  out = apply(out.workspace, { type: "issue.delete", issueIds: [a!.id] }, ctx());
  const child = out.workspace.issues.find((i) => i.id === b!.id)!;
  assert.equal(child.parentId, null);
  assert.deepEqual(child.links, []);
});

test("only the author edits or deletes a comment", () => {
  const w = ws();
  const id = w.issues[0]!.id;
  const added = apply(w, { type: "comment.add", target: "issue", targetId: id, body: "Mine" }, ctx());
  const someone = w.memberships.find((m) => m.projectRole === "contributor")!.userId;
  assert.throws(
    () => apply(added.workspace, { type: "comment.edit", target: "issue", targetId: id, commentId: added.result.id, body: "Theirs" }, ctx(someone)),
    /your own comments/,
  );
  const removed = apply(added.workspace, { type: "comment.delete", target: "issue", targetId: id, commentId: added.result.id }, ctx());
  assert.ok(!removed.workspace.issues[0]!.comments.some((c) => c.id === added.result.id));
});

test("work log parses durations", () => {
  const w = ws();
  const id = w.issues[0]!.id;
  const out = apply(w, { type: "worklog.add", issueId: id, spent: "1h 30m", note: "pairing" }, ctx());
  assert.equal(out.workspace.issues[0]!.worklogs!.at(-1)!.minutes, 90);
  assert.throws(() => apply(w, { type: "worklog.add", issueId: id, spent: "soon", note: "" }, ctx()), /45m/);
});

test("WIP limits are whole numbers or none", () => {
  const w = ws();
  const id = w.workflow.statuses[1]!.id;
  assert.equal(apply(w, { type: "board.wip", statusId: id, limit: 3.6 }, ctx()).workspace.workflow.statuses[1]!.wipLimit, 4);
  assert.equal(apply(w, { type: "board.wip", statusId: id, limit: 0 }, ctx()).workspace.workflow.statuses[1]!.wipLimit, null);
});

test("a sprint is created, started and completed with a report", () => {
  let w = ws();
  const active = w.sprints!.find((s) => s.state === "active");
  if (active) w = apply(w, { type: "sprint.complete", sprintId: active.id, destination: "backlog" }, ctx()).workspace;
  assert.equal(w.sprint, null);
  assert.throws(() => apply(w, { type: "sprint.create", name: "S", goal: "", startsOn: "2026-12-10", endsOn: "2026-12-01" }, ctx()), /end after it starts/);
  const made = apply(w, { type: "sprint.create", name: " Sprint 7 ", goal: "Ship", startsOn: "2026-12-01", endsOn: "2026-12-14" }, ctx());
  const id = made.result.id;
  const [a, b] = made.workspace.issues.filter((i) => !i.archived);
  let next = apply(made.workspace, { type: "sprint.plan", issueIds: [a!.id, b!.id], sprintId: id }, ctx()).workspace;
  next = apply(next, { type: "issue.done", issueId: a!.id, done: true }, ctx()).workspace;
  next = apply(next, { type: "issue.done", issueId: b!.id, done: false }, ctx()).workspace;
  next = apply(next, { type: "sprint.start", sprintId: id }, ctx()).workspace;
  assert.equal(next.sprint?.id, id);
  assert.throws(() => apply(next, { type: "sprint.start", sprintId: id }, ctx()), /Complete the active sprint/);
  const closed = apply(next, { type: "sprint.complete", sprintId: id, destination: "new" }, ctx()).workspace;
  const sprint = closed.sprints!.find((s) => s.id === id)!;
  assert.equal(sprint.state, "closed");
  assert.deepEqual(sprint.report!.completedIssueIds, [a!.id]);
  assert.deepEqual(sprint.report!.carriedIssueIds, [b!.id]);
  const continued = closed.sprints!.find((s) => s.name === "Sprint 7 (continued)")!;
  assert.equal(closed.issues.find((i) => i.id === b!.id)!.sprintId, continued.id);
  assert.equal(closed.sprint, null);
});

test("contributors can't manage sprints", () => {
  const contributor = demoWorkspace.memberships.find((m) => m.projectRole === "contributor")!.userId;
  assert.throws(() => apply(ws(), { type: "sprint.create", name: "S", goal: "", startsOn: "2026-12-01", endsOn: "2026-12-14" }, ctx(contributor)), /permission/);
});

test("roadmap dates must run forwards", () => {
  const w = ws();
  const id = w.issues[0]!.id;
  assert.throws(() => apply(w, { type: "issue.dates", issueId: id, startOn: "2026-12-10", dueOn: "2026-12-01" }, ctx()), /after the start/);
  const out = apply(w, { type: "issue.dates", issueId: id, startOn: "2026-12-01", dueOn: "2026-12-10" }, ctx());
  assert.equal(out.workspace.issues[0]!.dueOn, "2026-12-10");
});

test("a change record carries the values before and after, field by field", () => {
  const w = ws();
  const issue = w.issues[0]!;
  const set = apply(w, { type: "issue.set", issueIds: [issue.id], field: "priority", value: "lowest" }, ctx());
  const values = set.record.values!;
  assert.deepEqual(Object.keys(values.issues), [issue.id]);
  const { before, after } = values.issues[issue.id]!;
  assert.equal(before!.priority, issue.priority);
  assert.equal(after!.priority, "lowest");
  // Only what changed: the summary, say, isn't listed.
  assert.ok(!("summary" in before!) && !("summary" in after!));
  assert.deepEqual(values.pages, {});

  const created = apply(w, { type: "issue.create", fields: { summary: "Brand new" } }, ctx());
  const id = created.result.id;
  assert.equal(created.record.values!.issues[id]!.before, null);
  assert.equal(created.record.values!.issues[id]!.after!.summary, "Brand new");

  const deleted = apply(created.workspace, { type: "issue.delete", issueIds: [id] }, ctx());
  assert.equal(deleted.record.values!.issues[id]!.after, null);
  assert.equal(deleted.record.values!.issues[id]!.before!.summary, "Brand new");

  // A change to another part of the workspace lists that part whole.
  const label = apply(w, { type: "label.save", name: "urgent", color: "#d33a2c" }, ctx());
  const labels = label.record.values!.workspace.labels!;
  assert.ok(!JSON.stringify(labels.before ?? []).includes("urgent"));
  assert.ok(JSON.stringify(labels.after).includes("urgent"));

  // Applying the "before" side undoes it, which is what sync and an undo panel rely on.
  const back = structuredClone(set.workspace);
  Object.assign(back.issues.find((item) => item.id === issue.id)!, before);
  assert.deepEqual(back.issues, w.issues);
});

test("reactions and votes toggle per person, and viewers can give them", () => {
  let w = ws();
  const issue = w.issues[0]!;
  w = apply(w, { type: "comment.add", target: "issue", targetId: issue.id, body: "Ship it" }, ctx()).workspace;
  const commentId = w.issues[0]!.comments.at(-1)!.id;
  w = apply(w, { type: "comment.react", target: "issue", targetId: issue.id, commentId, emoji: "🎉" }, ctx()).workspace;
  w = apply(w, { type: "comment.react", target: "issue", targetId: issue.id, commentId, emoji: "🎉" }, ctx(viewer)).workspace;
  assert.deepEqual(w.issues[0]!.comments.at(-1)!.reactions, { "🎉": [owner, viewer] });
  w = apply(w, { type: "comment.react", target: "issue", targetId: issue.id, commentId, emoji: "🎉" }, ctx()).workspace;
  w = apply(w, { type: "comment.react", target: "issue", targetId: issue.id, commentId, emoji: "🎉" }, ctx(viewer)).workspace;
  assert.equal(w.issues[0]!.comments.at(-1)!.reactions, undefined);
  assert.throws(() => apply(w, { type: "comment.react", target: "issue", targetId: issue.id, commentId, emoji: "💩" }, ctx()), CoreError);
  w = apply(w, { type: "issue.vote", issueId: issue.id }, ctx(viewer)).workspace;
  assert.deepEqual(w.issues[0]!.votes, [viewer]);
  w = apply(w, { type: "issue.vote", issueId: issue.id }, ctx(viewer)).workspace;
  assert.equal(w.issues[0]!.votes, undefined);
});

test("deleting moves to the Trash; restoring puts links and children back; purging returns files", () => {
  let w = ws();
  const [a, b] = [w.issues[0]!, w.issues[1]!];
  w = apply(w, { type: "link.add", issueId: a.id, linkType: "blocks", otherId: b.id }, ctx()).workspace;
  const children = w.issues.filter((issue) => issue.parentId === a.id).map((issue) => issue.id);
  const deleted = apply(w, { type: "issue.delete", issueIds: [a.id] }, ctx());
  w = deleted.workspace;
  assert.deepEqual(deleted.result.attachmentIds, []);
  assert.equal(w.issues.some((issue) => issue.id === a.id), false);
  assert.equal(w.trash!.length, 1);
  // New issues don't reuse a trashed issue's number.
  const made = apply(w, { type: "issue.create", fields: { summary: "Next one" } }, ctx());
  assert.notEqual(made.result.key, a.key);
  w = apply(made.workspace, { type: "trash.restore", ids: [a.id] }, ctx()).workspace;
  const back = w.issues.find((issue) => issue.id === a.id)!;
  assert.equal(back.key, a.key);
  assert.ok(w.issues.find((issue) => issue.id === b.id)!.links!.some((link) => link.type === "is_blocked_by" && link.issueId === a.id));
  assert.deepEqual(w.issues.filter((issue) => issue.parentId === a.id).map((issue) => issue.id).sort(), [...children].sort());
  assert.equal(w.trash!.length, 0);
  const page = w.pages[0]!;
  w = apply(w, { type: "page.delete", pageId: page.id }, ctx()).workspace;
  assert.equal(apply(w, { type: "trash.purge", ids: null }, ctx()).workspace.trash!.length, 1);
  assert.equal(apply(w, { type: "trash.purge", ids: [page.id] }, ctx()).workspace.trash!.length, 0);
});

test("a project summary counts open, overdue and mine, and the sprint's points", async () => {
  const { projectSummary } = await import("./portfolio");
  const w = ws();
  const row = projectSummary(w, "2026-11-26");
  assert.equal(row.slug, w.slug);
  assert.equal(row.open + row.done, w.issues.filter((issue) => !issue.archived && !issue.triage && issue.type !== "epic").length);
  assert.ok(row.mine <= row.open);
  if (w.sprint) assert.equal(row.sprint!.name, w.sprint.name);
});

test("goals: epics link to a goal and its progress counts the issues under them", async () => {
  let w = ws();
  const saved = apply(w, { type: "goal.save", title: "Ship the beta", quarter: "2026-Q4" }, ctx());
  w = saved.workspace;
  const goalId = saved.result.id;
  const epic = w.issues.find((issue) => issue.type === "epic")!;
  const story = w.issues.find((issue) => issue.type !== "epic")!;
  assert.throws(() => apply(w, { type: "goal.link", issueIds: [story.id], goalId }, ctx()), CoreError);
  assert.throws(() => apply(w, { type: "goal.save", title: "x", quarter: "Q4" }, ctx()), CoreError);
  w = apply(w, { type: "goal.link", issueIds: [epic.id], goalId }, ctx()).workspace;
  const { goalProgress } = await import("./goals");
  const progress = goalProgress(w, goalId);
  assert.equal(progress.epics.length, 1);
  assert.ok(progress.total > 0);
  assert.ok(progress.percent >= 0 && progress.percent <= 100);
  w = apply(w, { type: "goal.delete", goalId }, ctx()).workspace;
  assert.equal(w.issues.find((issue) => issue.id === epic.id)!.goalId, undefined);
});

test("workflow rules: a status can limit where issues come from and what they need", () => {
  let w = ws();
  const [todo, doing, done] = ["todo", "in_progress", "done"].map((category) => w.workflow.statuses.find((s) => s.category === category)!);
  w = apply(w, { type: "status.rules", statusId: done.id, from: [doing.id], requires: ["assigneeId", "storyPoints"] }, ctx()).workspace;
  const issue = w.issues.find((item) => item.statusId === todo.id && item.type !== "epic")!;
  assert.throws(() => apply(w, { type: "issue.move", issueId: issue.id, statusId: done.id }, ctx()), /only takes issues from/);
  w = apply(w, { type: "issue.update", issueIds: [issue.id], fields: { assigneeId: null, storyPoints: null } }, ctx()).workspace;
  w = apply(w, { type: "issue.move", issueId: issue.id, statusId: doing.id }, ctx()).workspace;
  assert.throws(() => apply(w, { type: "issue.move", issueId: issue.id, statusId: done.id }, ctx()), /needs an assignee and story points before it can move to/);
  w = apply(w, { type: "issue.update", issueIds: [issue.id], fields: { assigneeId: owner, storyPoints: 3, statusId: done.id } }, ctx()).workspace;
  assert.equal(w.issues.find((item) => item.id === issue.id)!.statusId, done.id);
  w = apply(w, { type: "status.rules", statusId: done.id, from: null, requires: [] }, ctx()).workspace;
  assert.equal(w.workflow.statuses.find((s) => s.id === done.id)!.from, undefined);
});

test("automations: label on create sets priority, a move to done closes children, rules don't chain", () => {
  let w = ws();
  const done = w.workflow.statuses.find((s) => s.category === "done")!;
  const doing = w.workflow.statuses.find((s) => s.category === "in_progress")!;
  w = apply(w, { type: "automation.save", rule: { when: { on: "created", label: "bug" }, then: { do: "priority", value: "high" } } }, ctx()).workspace;
  w = apply(w, { type: "automation.save", rule: { when: { on: "moved", statusId: done.id }, then: { do: "close_children" } } }, ctx()).workspace;
  w = apply(w, { type: "automation.save", rule: { when: { on: "created", label: "bug" }, then: { do: "status", statusId: doing.id } } }, ctx()).workspace;
  assert.match(w.automations![0]!.name, /When an issue is created with the label bug, set priority to high/);
  const made = apply(w, { type: "issue.create", fields: { summary: "Crash on save", labels: ["bug"], priority: "low" } }, ctx());
  w = made.workspace;
  const bug = w.issues.find((issue) => issue.id === made.result.id)!;
  assert.equal(bug.priority, "high");
  assert.equal(bug.statusId, doing.id);
  assert.ok(bug.activity!.some((entry) => entry.via?.startsWith("automation:")));
  const parent = w.issues.find((issue) => w.issues.some((child) => child.parentId === issue.id && child.statusId !== done.id))!;
  w = apply(w, { type: "issue.move", issueId: parent.id, statusId: done.id }, ctx()).workspace;
  assert.ok(w.issues.filter((issue) => issue.parentId === parent.id && !issue.archived).every((child) => child.statusId === done.id));
  // A rule that the workflow refuses is skipped, not an error.
  w = apply(w, { type: "status.rules", statusId: doing.id, from: null, requires: ["assigneeId"] }, ctx()).workspace;
  const next = apply(w, { type: "issue.create", fields: { summary: "Another crash", labels: ["bug"] } }, ctx());
  assert.notEqual(next.workspace.issues.find((issue) => issue.id === next.result.id)!.statusId, doing.id);
});

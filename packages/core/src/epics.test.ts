import assert from "node:assert/strict";
import { test } from "node:test";
import { epicSummaries } from "./epics";
import type { Issue, Workspace } from "@hermione/domain";

const statuses = [
  { id: "s1", key: "todo", name: "To do", category: "todo", position: 0 },
  { id: "s2", key: "in_progress", name: "In progress", category: "in_progress", position: 1 },
  { id: "s4", key: "done", name: "Done", category: "done", position: 3 },
  { id: "s3", key: "in_review", name: "In review", category: "in_progress", position: 2 },
];

let n = 0;
function issue(over: Partial<Issue>): Issue {
  n += 1;
  return {
    id: `i${n}`, key: `AB-${n}`, summary: `Issue ${n}`, description: "", type: "task", statusId: "s1", priority: "medium",
    assigneeId: null, reporterId: "u1", labels: [], parentId: null, sprintId: null, storyPoints: null, dueOn: null, startOn: null,
    links: [], comments: [], archived: false, triage: false, rank: `${n}`, createdAt: "2026-11-01T00:00:00Z", updatedAt: `2026-11-${String(n).padStart(2, "0")}T00:00:00Z`,
    ...over,
  } as Issue;
}

test("epics count everything under them, however deep", () => {
  n = 0;
  const hermione = issue({ type: "epic", summary: "Hermione", priority: "high" });
  const sirius = issue({ type: "epic", summary: "Sirius", statusId: "s4" });
  const story = issue({ type: "story", parentId: hermione.id, statusId: "s2", storyPoints: 5, assigneeId: "u1" });
  const sub = issue({ type: "subtask", parentId: story.id, statusId: "s4", storyPoints: 2 });
  const late = issue({ parentId: hermione.id, dueOn: "2026-11-20", priority: "low", comments: [{ id: "c1", authorId: "u1", body: "late one", createdAt: "2026-11-25T00:00:00Z" }] as Issue["comments"] });
  const blocker = issue({ summary: "outside" });
  const stuck = issue({ parentId: hermione.id, priority: "highest", links: [{ type: "is_blocked_by", issueId: blocker.id }] as Issue["links"] });
  const gone = issue({ parentId: hermione.id, archived: true });
  const workspace = { workflow: { statuses }, issues: [hermione, sirius, story, sub, late, blocker, stuck, gone] } as unknown as Workspace;

  const rows = epicSummaries(workspace, "2026-12-01");
  assert.deepEqual(rows.map((row) => row.summary), ["Hermione", "Sirius", "No epic"]);
  const [h, s, none] = rows;
  assert.equal(h!.total, 4);
  assert.equal(h!.doneCount, 1);
  assert.equal(h!.started, 1);
  assert.equal(h!.percent, 25);
  assert.deepEqual(h!.byStatus.map((part) => [part.key, part.count]), [["todo", 2], ["in_progress", 1], ["in_review", 0], ["done", 1]]);
  assert.deepEqual(h!.points, { total: 7, done: 2 });
  assert.equal(h!.overdue, 1);
  assert.equal(h!.blocked, 1);
  assert.equal(h!.unassigned, 2);
  assert.deepEqual(h!.open.map((item) => item.key), [late.key, stuck.key, story.key]);
  assert.equal(h!.comments[0]!.body, "late one");
  assert.equal(h!.dueOn, "2026-11-20");
  assert.equal(s!.done, true);
  assert.equal(s!.total, 0);
  assert.equal(none!.id, null);
  assert.deepEqual(none!.open.map((item) => item.key), [blocker.key]);
});

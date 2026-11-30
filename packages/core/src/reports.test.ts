import { test } from "node:test";
import assert from "node:assert/strict";
import type { Workspace } from "@hermione/domain";
import { createdVsResolved, cumulativeFlow, flowTimes, median, statusTimeline } from "./reports";

const move = (at: string, from: string, to: string) => ({ id: at, actorId: "u", at, field: "statusId", from, to });
const workspace = {
  workflow: {
    statuses: [
      { id: "t", name: "To do", category: "todo", position: 0 },
      { id: "p", name: "In progress", category: "in_progress", position: 1 },
      { id: "d", name: "Done", category: "done", position: 2 },
    ],
  },
  issues: [
    { key: "A-1", summary: "Shipped", statusId: "d", createdAt: "2026-11-02T09:00:00Z", updatedAt: "2026-11-06T09:00:00Z", activity: [move("2026-11-04T09:00:00Z", "To do", "In progress"), move("2026-11-06T09:00:00Z", "In progress", "Done")] },
    { key: "A-2", summary: "Started", statusId: "p", createdAt: "2026-11-03T09:00:00Z", updatedAt: "2026-11-05T09:00:00Z", activity: [move("2026-11-05T09:00:00Z", "To do", "In progress")] },
    { key: "A-3", summary: "Straight to done", statusId: "d", createdAt: "2026-11-09T09:00:00Z", updatedAt: "2026-11-10T09:00:00Z", activity: [move("2026-11-10T09:00:00Z", "To do", "Done")] },
  ],
} as unknown as Workspace;

test("a timeline follows status moves by kind", () => {
  assert.deepEqual(statusTimeline(workspace, workspace.issues[0]!).map((step) => step.category), ["todo", "in_progress", "done"]);
});

test("lead and cycle time for finished issues", () => {
  const times = flowTimes(workspace, "2026-11-01", "2026-11-30");
  assert.deepEqual(times.map((item) => [item.key, item.leadDays, item.cycleDays]), [["A-1", 4, 2], ["A-3", 1, null]]);
  assert.equal(median([4, 1]), 2.5);
});

test("cumulative flow counts each issue in one state per day", () => {
  const flow = cumulativeFlow(workspace, "2026-11-01", "2026-11-06");
  assert.deepEqual(flow[0], { on: "2026-11-01", todo: 0, in_progress: 0, done: 0 });
  assert.deepEqual(flow[4], { on: "2026-11-05", todo: 0, in_progress: 2, done: 0 });
  assert.deepEqual(flow[5], { on: "2026-11-06", todo: 0, in_progress: 1, done: 1 });
});

test("created and resolved per week starting Monday", () => {
  const weeks = createdVsResolved(workspace, "2026-11-02", "2026-11-15");
  assert.deepEqual(weeks, [{ week: "2026-11-02", created: 2, resolved: 1 }, { week: "2026-11-09", created: 1, resolved: 1 }]);
});

test("work finished late in the evening counts on that day where you are, not on the next day in UTC", () => {
  // 23:30 on Nov 29 local time is already Nov 30 in UTC for anyone west of Greenwich.
  const at = new Date(2026, 10, 29, 23, 30).toISOString();
  const late = { ...workspace, issues: [{ key: "B-1", summary: "Late", statusId: "d", createdAt: new Date(2026, 10, 29, 9).toISOString(), updatedAt: at, activity: [move(at, "To do", "Done")] }] } as unknown as Workspace;
  assert.deepEqual(flowTimes(late, "2026-11-01", "2026-11-29").map((item) => [item.key, item.doneOn]), [["B-1", "2026-11-29"]]);
  assert.deepEqual(cumulativeFlow(late, "2026-11-29", "2026-11-29")[0], { on: "2026-11-29", todo: 0, in_progress: 0, done: 1 });
});

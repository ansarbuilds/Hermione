import { test } from "node:test";
import assert from "node:assert/strict";
import type { Issue, Workspace } from "@hermione/domain";
import { dependencyWarnings, epicDependencies } from "./roadmap";

const issue = (id: string, type: Issue["type"], parentId: string | null, links: Issue["links"] = []): Issue =>
  ({ id, key: id.toUpperCase(), type, parentId, links, summary: id, statusId: "s", comments: [], labels: [] }) as unknown as Issue;

test("epics wait on each other through their children's blocked-by links", () => {
  const workspace = {
    issues: [
      issue("a", "epic", null),
      issue("b", "epic", null),
      issue("a1", "story", "a", [{ type: "is_blocked_by", issueId: "b2" }]),
      issue("b1", "story", "b"),
      issue("b2", "subtask", "b1", [{ type: "blocks", issueId: "a1" }]),
      issue("a2", "story", "a", [{ type: "is_blocked_by", issueId: "a1" }]),
    ],
  } as unknown as Workspace;
  const waits = epicDependencies(workspace);
  assert.deepEqual([...(waits.get("a") ?? [])], ["b"]);
  assert.equal(waits.has("b"), false);
  const items = [
    { id: "a", key: "A", startOn: "2026-12-01", endOn: "2026-12-20" },
    { id: "b", key: "B", startOn: "2026-11-20", endOn: "2026-12-05" },
  ];
  assert.deepEqual(dependencyWarnings(items, waits).get("a"), ["B"]);
  assert.equal(dependencyWarnings([{ ...items[0]!, startOn: "2026-12-06" }, items[1]!], waits).size, 0);
});

test("workload adds open points per person per sprint and flags more than usual", async () => {
  const { workload, overloaded } = await import("./workload");
  const workspace = {
    workflow: { statuses: [{ id: "todo", category: "todo" }, { id: "done", category: "done" }] },
    users: [{ id: "u1", name: "Sam" }],
    memberships: [{ userId: "u1", projectRole: "contributor" }],
    sprints: [
      { id: "old", name: "S1", state: "closed", startsOn: "2026-10-01", report: { completedIssueIds: ["d"], carriedIssueIds: [], committedPoints: 5, completedPoints: 5 } },
      { id: "now", name: "S2", state: "active", startsOn: "2026-11-01" },
    ],
    issues: [
      { id: "d", type: "story", assigneeId: "u1", sprintId: "old", storyPoints: 5, statusId: "done" },
      { id: "x", type: "story", assigneeId: "u1", sprintId: "now", storyPoints: 5, statusId: "todo" },
      { id: "y", type: "story", assigneeId: "u1", sprintId: "now", storyPoints: null, statusId: "todo" },
      { id: "z", type: "task", assigneeId: null, sprintId: "now", storyPoints: 3, statusId: "todo" },
    ],
  } as unknown as Workspace;
  const { sprints, rows } = workload(workspace);
  assert.deepEqual(sprints.map((sprint) => sprint.id), ["now"]);
  const sam = rows.find((row) => row.userId === "u1")!;
  assert.deepEqual(sam.cells.now, { points: 5, issues: 2, unestimated: 1 });
  assert.equal(sam.usual, 5);
  assert.equal(overloaded(sam.cells.now, sam.usual), false);
  assert.equal(overloaded({ points: 7, issues: 1, unestimated: 0 }, 5), true);
  assert.equal(rows.at(-1)!.name, "Unassigned");
});

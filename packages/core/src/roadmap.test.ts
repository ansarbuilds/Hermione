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

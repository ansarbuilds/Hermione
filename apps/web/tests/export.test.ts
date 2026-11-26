import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { demoWorkspace, type Workspace } from "@hermione/domain";
import { parseCsv } from "../lib/csv";
import { dueItems } from "../lib/due";
import { issuesCsv } from "../lib/export";

describe("export and reminders (shared by the Node server and the new app)", () => {
  it("writes every issue as a CSV row with names, not ids", () => {
    const rows = parseCsv(issuesCsv(demoWorkspace));
    assert.equal(rows[0]![0], "key");
    assert.equal(rows.length, demoWorkspace.issues.length + 1);
    const first = demoWorkspace.issues[0]!;
    const row = rows.find((cells) => cells[0] === first.key)!;
    assert.equal(row[1], first.summary);
    assert.equal(row[3], demoWorkspace.workflow.statuses.find((status) => status.id === first.statusId)!.name);
  });

  it("reminds about open work due today or late, not done or later work", () => {
    const [a, b, c, d] = demoWorkspace.issues;
    const done = demoWorkspace.workflow.statuses.find((status) => status.category === "done")!.id;
    const open = demoWorkspace.workflow.statuses.find((status) => status.category !== "done")!.id;
    const workspace: Workspace = {
      ...demoWorkspace,
      issues: [
        { ...a!, statusId: open, assigneeId: null, dueOn: "2026-11-26" },
        { ...b!, statusId: open, assigneeId: null, dueOn: "2026-11-20" },
        { ...c!, statusId: done, assigneeId: null, dueOn: "2026-11-20" },
        { ...d!, statusId: open, assigneeId: null, dueOn: "2026-12-01" },
      ],
    };
    assert.deepEqual(
      dueItems([workspace], "2026-11-26").map((item) => [item.key, item.overdue]),
      [
        [a!.key, false],
        [b!.key, true],
      ],
    );
  });
});

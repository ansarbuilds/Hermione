import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { backlogIssues, boardColumns } from "./board";
import { demoWorkspace } from "./fixtures";
import { issueChanges } from "./history";
import { headingId, mentions, outline, parseMarkdown } from "./markdown";
import { labelColor, normalizeWorkspace } from "./normalize";

describe("normalizeWorkspace", () => {
  it("fills collections and keeps the active sprint in step", () => {
    const workspace = normalizeWorkspace(demoWorkspace);
    assert.equal(workspace.sprints?.length, 1);
    assert.equal(workspace.sprint?.id, demoWorkspace.sprint?.id);
    for (const issue of workspace.issues) {
      assert.deepEqual(issue.links, []);
      assert.ok(issue.watcherIds?.includes(issue.reporterId));
    }
  });

  it("has no active sprint once it is closed", () => {
    const closed = normalizeWorkspace({ ...demoWorkspace, sprint: null, sprints: [{ ...demoWorkspace.sprint!, state: "closed" }] });
    assert.equal(closed.sprint, null);
  });
});

describe("board and backlog", () => {
  it("leaves archived issues off the board and out of the backlog", () => {
    const first = demoWorkspace.issues[0]!;
    const workspace = normalizeWorkspace({ ...demoWorkspace, issues: demoWorkspace.issues.map((issue) => (issue.id === first.id ? { ...issue, archived: true } : issue)) });
    assert.ok(!boardColumns(workspace).flatMap((column) => column.issues).some((issue) => issue.id === first.id));
    assert.ok(!backlogIssues(workspace).some((issue) => issue.id === first.id));
  });

  it("puts issues from a closed sprint back in the backlog", () => {
    const sprint = { ...demoWorkspace.sprint!, state: "closed" as const };
    const workspace = normalizeWorkspace({ ...demoWorkspace, sprint: null, sprints: [sprint] });
    const inSprint = demoWorkspace.issues.filter((issue) => issue.sprintId === sprint.id && !issue.archived);
    assert.ok(inSprint.every((issue) => backlogIssues(workspace).some((item) => item.id === issue.id)));
  });
});

describe("issue history", () => {
  it("records one entry per changed field with readable names", () => {
    const before = demoWorkspace.issues[0]!;
    const after = { ...before, priority: "low" as const, labels: ["a", "b"], description: "new text" };
    const entries = issueChanges(before, after, "me", "2026-01-01T00:00:00Z", (field, value) => (field === "priority" ? `P:${value}` : Array.isArray(value) ? value.join(", ") : value === null ? null : String(value)));
    assert.deepEqual(entries.map((entry) => entry.field).sort(), ["description", "labels", "priority"]);
    const priority = entries.find((entry) => entry.field === "priority")!;
    assert.equal(priority.to, "P:low");
    assert.equal(entries.find((entry) => entry.field === "description")!.to, null);
  });

  it("records nothing when nothing changed", () => {
    const issue = demoWorkspace.issues[0]!;
    assert.equal(issueChanges(issue, { ...issue }, "me", "now").length, 0);
  });
});

describe("markdown", () => {
  it("parses task lists, tables, rules and heading ids", () => {
    const blocks = parseMarkdown("## Plan\n\n- [ ] one\n- [x] two\n\n| A | B |\n| --- | :-: |\n| 1 | 2 |\n\n---\n\n## Plan");
    assert.deepEqual(blocks.map((block) => block.type), ["h", "tasks", "table", "hr", "h"]);
    const tasks = blocks[1] as Extract<(typeof blocks)[number], { type: "tasks" }>;
    assert.deepEqual(tasks.items.map((item) => item.checked), [false, true]);
    const table = blocks[2] as Extract<(typeof blocks)[number], { type: "table" }>;
    assert.deepEqual(table.align, [null, "center"]);
    assert.deepEqual(outline("## Plan\n\n## Plan").map((item) => item.id), ["plan", "plan-2"]);
  });

  it("finds mentions and makes heading ids", () => {
    assert.deepEqual(mentions("Thanks @priya and @Noah, not me@example.com"), ["priya", "noah"]);
    assert.equal(headingId("Why **now**?"), "why-now");
  });
});

describe("labels", () => {
  it("uses a saved colour, or a stable one from the name", () => {
    assert.equal(labelColor("design", { labels: [{ name: "Design", color: "#123456" }] }), "#123456");
    assert.equal(labelColor("api"), labelColor("API"));
  });
});

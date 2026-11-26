import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { dateIn, interpret } from "@hermione/core/assistant";

const ctx = { currentKey: "HER-3", statuses: ["To do", "In progress", "In review", "Done"] };
const run = (text: string) => interpret(text, ctx);

describe("assistant engine", () => {
  const cases: [string, unknown][] = [
    ["switch to dark mode", [{ tool: "set_theme", args: { theme: "dark" } }]],
    ["make the text bigger", [{ tool: "set_text_size", args: { size: "large" } }]],
    ["make the font much bigger", [{ tool: "set_text_size", args: { size: "larger" } }]],
    ["change the colour to purple", [{ tool: "set_accent", args: { accent: "violet" } }]],
    ["go to the backlog", [{ tool: "navigate", args: { view: "backlog" } }]],
    ["open HER-5", [{ tool: "navigate", args: { issue: "HER-5" } }]],
    ["move HER-5 to done", [{ tool: "update_issues", args: { keys: ["HER-5"], status: "Done" } }]],
    ["mark this as in review", [{ tool: "update_issues", args: { keys: ["HER-3"], status: "In review" } }]],
    ["assign HER-2 and HER-4 to @priya", [{ tool: "update_issues", args: { keys: ["HER-2", "HER-4"], assignee: "priya" } }]],
    ["make HER-8 urgent", [{ tool: "update_issues", args: { keys: ["HER-8"], priority: "highest" } }]],
    ["put HER-6 in the current sprint", [{ tool: "update_issues", args: { keys: ["HER-6"], sprint: "current" } }]],
    ["plan the next sprint with 15 points", [{ tool: "plan_sprint", args: { sprint: "next", points: 15 } }]],
    ["what's assigned to me", [{ tool: "search_issues", args: { assignee: "me" } }]],
    ["give me a standup summary", [{ tool: "summarize", args: { scope: "sprint" } }]],
    ["archive HER-12", [{ tool: "archive_issues", args: { keys: ["HER-12"] } }]],
    ["comment on HER-5: looks good to ship", [{ tool: "comment", args: { key: "HER-5", text: "looks good to ship" } }]],
    ["write a page about release checklist", [{ tool: "create_page", args: { title: "Release checklist" } }]],
  ];
  for (const [text, expected] of cases) {
    it(text, () => assert.deepEqual(run(text), expected));
  }

  it("creates an issue with fields pulled from the sentence", () => {
    const [call] = run("create a bug: login fails on Safari, high priority, assigned to @noah, 3 points, label auth")!;
    assert.equal(call!.tool, "create_issue");
    assert.deepEqual(call!.args, { summary: "Login fails on Safari", type: "bug", priority: "high", assignee: "noah", points: 3, labels: ["auth"] });
  });

  it("splits two requests", () => {
    const calls = run("move HER-1 to done and assign HER-2 to @jules")!;
    assert.deepEqual(calls.map((call) => call.tool), ["update_issues", "update_issues"]);
  });

  it("merges two changes to the same issue", () => {
    assert.deepEqual(run("move this to in review and make it urgent"), [{ tool: "update_issues", args: { keys: ["HER-3"], status: "In review", priority: "highest" } }]);
  });

  it("says when it doesn't understand", () => {
    assert.equal(run("what is the meaning of life"), null);
  });

  it("reads due dates", () => {
    const wednesday = new Date(2026, 10, 25);
    assert.equal(dateIn("by friday", wednesday), "2026-11-27");
    assert.equal(dateIn("tomorrow", wednesday), "2026-11-26");
    assert.equal(dateIn("dec 3", wednesday), "2026-12-03");
  });
});

import { test } from "node:test";
import assert from "node:assert/strict";
import type { Workspace } from "@hermione/domain";
import { dayOf, importRowsFrom } from "./importers";

const workspace = {
  workflow: {
    statuses: [
      { id: "a", name: "To do", category: "todo", position: 0 },
      { id: "b", name: "In progress", category: "in_progress", position: 1 },
      { id: "c", name: "Done", category: "done", position: 2 },
    ],
  },
} as unknown as Workspace;

test("dates from each tool become days", () => {
  assert.equal(dayOf("2026-11-27T10:00:00Z"), "2026-11-27");
  assert.equal(dayOf("27/Nov/26 3:00 PM"), "2026-11-27");
  assert.equal(dayOf("11/27/2026"), "2026-11-27");
  assert.equal(dayOf("nonsense"), "");
});

test("a Jira CSV: repeated label columns, story points and statuses by meaning", () => {
  const csv = "Summary,Issue key,Issue Type,Status,Priority,Assignee,Labels,Labels,Custom field (Story Points),Due Date,Description\nLogin breaks,WEB-7,Bug,Code Review,Blocker,mina,web,auth,5,27/Nov/26 3:00 PM,It fails\n";
  const { source, rows } = importRowsFrom(workspace, "jira.csv", csv);
  assert.equal(source, "jira");
  assert.deepEqual(rows[0], { summary: "Login breaks", type: "bug", status: "In progress", priority: "highest", assignee: "mina", points: "5", labels: "web;auth", due: "2026-11-27", description: "It fails\n\n_Imported from Jira: WEB-7_" });
});

test("a Linear CSV", () => {
  const csv = "ID,Team,Title,Description,Status,Priority,Assignee,Labels,Estimate,Due Date\nENG-3,Eng,Ship it,,Canceled,Urgent,jo,\"Bug, ui\",2,2026-12-01\n";
  const { source, rows } = importRowsFrom(workspace, "linear.csv", csv);
  assert.equal(source, "linear");
  assert.equal(rows[0]!.status, "Done");
  assert.equal(rows[0]!.priority, "highest");
  assert.equal(rows[0]!.type, "bug");
  assert.equal(rows[0]!.labels, "Bug;ui");
});

test("a Trello board: list names become statuses, archived cards are skipped", () => {
  const board = { lists: [{ id: "l1", name: "Doing" }, { id: "l2", name: "Backlog" }], labels: [{ id: "x", name: "design" }], members: [{ id: "m", username: "mina" }], cards: [{ name: "Sketch", idList: "l1", idLabels: ["x"], idMembers: ["m"], desc: "Rough", shortUrl: "https://trello.com/c/1" }, { name: "Old", idList: "l2", closed: true }] };
  const { source, rows } = importRowsFrom(workspace, "board.json", JSON.stringify(board));
  assert.equal(source, "trello");
  assert.equal(rows.length, 1);
  assert.equal(rows[0]!.status, "In progress");
  assert.equal(rows[0]!.labels, "design");
  assert.equal(rows[0]!.assignee, "mina");
});

test("GitHub issues: pull requests are skipped and closed ones are done", () => {
  const issues = [{ title: "Crash on start", state: "closed", number: 4, labels: [{ name: "bug" }, { name: "priority: high" }], assignees: [{ login: "jo" }], body: "Trace" }, { title: "A PR", pull_request: {} }];
  const { source, rows } = importRowsFrom(workspace, "issues.json", JSON.stringify(issues));
  assert.equal(source, "github");
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0]!.status, rows[0]!.type, rows[0]!.priority, rows[0]!.assignee], ["Done", "bug", "high", "jo"]);
});

test("Hermione's own CSV still needs a summary column", () => {
  assert.equal(importRowsFrom(workspace, "x.csv", "summary,status\nHello,done\n").rows[0]!.status, "Done");
  assert.throws(() => importRowsFrom(workspace, "x.csv", "name\nHello\n"), /summary/);
  assert.throws(() => importRowsFrom(workspace, "x.json", "{\"a\":1}"), /Trello/);
});

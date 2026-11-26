import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { demoWorkspace, normalizeWorkspace } from "@hermione/domain";
import { burndown } from "../lib/burndown";
import { parseCsv, toCsv } from "../lib/csv";
import { diffLines } from "../lib/diff";
import { parseDuration } from "../lib/duration";

describe("parseDuration", () => {
  it("reads hours, minutes, days and bare numbers", () => {
    assert.equal(parseDuration("1h 30m"), 90);
    assert.equal(parseDuration("2h"), 120);
    assert.equal(parseDuration("1.5h"), 90);
    assert.equal(parseDuration("45"), 45);
    assert.equal(parseDuration("1d"), 480);
  });
  it("refuses text it can't read", () => {
    assert.equal(parseDuration(""), null);
    assert.equal(parseDuration("soon"), null);
    assert.equal(parseDuration("2 hours"), null);
  });
});

describe("csv", () => {
  it("round-trips quotes, commas and line breaks", () => {
    const rows = [["summary", "labels"], ['Say "hi", then', "a;b"], ["two\nlines", ""]];
    assert.deepEqual(parseCsv(toCsv(rows)), rows.map((row) => row.map(String)));
  });
  it("handles CRLF and skips blank lines", () => {
    assert.deepEqual(parseCsv("a,b\r\n1,2\r\n\r\n"), [["a", "b"], ["1", "2"]]);
  });
});

describe("diffLines", () => {
  it("marks added and removed lines and keeps the rest", () => {
    const lines = diffLines("one\ntwo\nthree", "one\nthree\nfour");
    assert.deepEqual(lines, [
      { kind: "same", text: "one" },
      { kind: "removed", text: "two" },
      { kind: "same", text: "three" },
      { kind: "added", text: "four" },
    ]);
  });
});

describe("burndown", () => {
  it("starts at the sprint's points and ends with the ideal at zero", () => {
    const workspace = normalizeWorkspace(demoWorkspace);
    const points = burndown(workspace, workspace.sprint!, "2026-11-25");
    const total = workspace.issues.filter((issue) => issue.sprintId === workspace.sprint!.id).reduce((sum, issue) => sum + (issue.storyPoints ?? 0), 0);
    assert.equal(points[0]!.ideal, total);
    assert.equal(points[points.length - 1]!.ideal, 0);
    assert.equal(points[points.length - 1]!.remaining, null, "days after today are not drawn");
    assert.ok(points.every((point, i) => i === 0 || point.remaining === null || point.remaining <= points[i - 1]!.remaining!));
  });
});

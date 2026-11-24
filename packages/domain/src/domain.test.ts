import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { backlogIssues, boardColumns, buildPageTree } from "./board";
import { demoWorkspace } from "./fixtures";
import { formatIssueKey, parseIssueKey } from "./keys";
import { parseMarkdown } from "./markdown";
import { can } from "./permissions";
import { defaultSoftwareStatuses } from "./workflow";

describe("issue keys", () => {
  it("formats and parses a project key", () => {
    assert.equal(formatIssueKey("HER", 12), "HER-12");
    assert.deepEqual(parseIssueKey(" HER-12 "), { projectKey: "HER", number: 12 });
    assert.equal(parseIssueKey("her-12"), null);
    assert.equal(parseIssueKey("HER"), null);
  });

  it("rejects a key or number the product cannot store", () => {
    assert.throws(() => formatIssueKey("h", 1));
    assert.throws(() => formatIssueKey("HER", 0));
  });
});

describe("permissions", () => {
  it("lets a viewer comment and refuses a transition", () => {
    const viewer = { orgRole: "member" as const, projectRole: "viewer" as const };
    assert.equal(can(viewer, "issue.comment"), true);
    assert.equal(can(viewer, "page.comment"), true);
    assert.equal(can(viewer, "issue.transition"), false);
    assert.equal(can(viewer, "issue.edit"), false);
  });

  it("lets a contributor edit work and pages", () => {
    const contributor = { orgRole: "member" as const, projectRole: "contributor" as const };
    assert.equal(can(contributor, "issue.edit"), true);
    assert.equal(can(contributor, "page.publish"), true);
    assert.equal(can(contributor, "project.manage"), false);
    assert.equal(can(contributor, "workspace.manage"), false);
  });

  it("keeps workspace administration with the organization", () => {
    assert.equal(can({ orgRole: "admin", projectRole: "viewer" }, "workspace.manage"), true);
    assert.equal(can({ orgRole: "member", projectRole: "admin" }, "board.manage"), true);
    assert.equal(can({ orgRole: "member", projectRole: "admin" }, "workspace.manage"), false);
    assert.equal(can({ orgRole: "guest", projectRole: "admin" }, "issue.comment"), false);
  });
});

describe("sample workspace", () => {
  it("matches the default software workflow", () => {
    assert.deepEqual(
      demoWorkspace.workflow.statuses.map((status) => status.key),
      defaultSoftwareStatuses.map((status) => status.key),
    );
  });

  it("splits the sprint and the backlog", () => {
    const columns = boardColumns(demoWorkspace);
    assert.deepEqual(
      columns.map((column) => [column.status.key, column.issues.map((issue) => issue.key)]),
      [
        ["todo", ["HER-8"]],
        ["in_progress", ["HER-1", "HER-3"]],
        ["in_review", ["HER-2", "HER-5"]],
        ["done", ["HER-4", "HER-9"]],
      ],
    );
    assert.deepEqual(
      backlogIssues(demoWorkspace).map((issue) => issue.key),
      ["HER-6", "HER-7", "HER-10", "HER-11", "HER-12"],
    );
  });

  it("builds the handbook tree", () => {
    const tree = buildPageTree(demoWorkspace.pages);
    assert.deepEqual(
      tree.map((node) => node.page.slug),
      ["getting-started", "product-principles", "engineering-handbook"],
    );
    assert.deepEqual(
      tree[2]?.children.map((node) => node.page.slug),
      ["workflow-notes"],
    );
  });

  it("keeps every reference intact", () => {
    const statusIds = new Set(demoWorkspace.workflow.statuses.map((status) => status.id));
    const userIds = new Set(demoWorkspace.users.map((user) => user.id));
    const issueIds = new Set(demoWorkspace.issues.map((issue) => issue.id));
    const pageIds = new Set(demoWorkspace.pages.map((page) => page.id));
    const keys = demoWorkspace.issues.map((issue) => issue.key);

    assert.equal(new Set(keys).size, keys.length);

    for (const issue of demoWorkspace.issues) {
      assert.equal(issue.key, formatIssueKey(demoWorkspace.project.key, issue.number));
      assert.ok(statusIds.has(issue.statusId));
      assert.ok(userIds.has(issue.reporterId));
      if (issue.assigneeId) assert.ok(userIds.has(issue.assigneeId));
      if (issue.parentId) {
        assert.notEqual(issue.parentId, issue.id);
        assert.ok(issueIds.has(issue.parentId));
      }
      assert.ok(issue.summary.length > 0);
      assert.ok(issue.description.length > 0);
    }

    for (const page of demoWorkspace.pages) {
      if (page.parentId) assert.ok(pageIds.has(page.parentId));
      assert.ok(userIds.has(page.authorId));
    }

    for (const membership of demoWorkspace.memberships) {
      assert.ok(userIds.has(membership.userId));
    }

    const noah = demoWorkspace.users.find((user) => user.handle === "noah");
    const noahMembership = demoWorkspace.memberships.find((membership) => membership.userId === noah?.id);
    assert.ok(noahMembership);
    assert.equal(can(noahMembership, "issue.transition"), false);
  });
});

describe("markdown", () => {
  it("parses the handbook subset", () => {
    const blocks = parseMarkdown("Intro\n\n## Section\n\n- one\n- two\n\n```\nline\n```\n");
    assert.deepEqual(
      blocks.map((block) => block.type),
      ["p", "h", "ul", "code"],
    );
    assert.deepEqual(blocks[2], { type: "ul", items: ["one", "two"] });
    assert.deepEqual(blocks[3], { type: "code", text: "line" });
  });
});

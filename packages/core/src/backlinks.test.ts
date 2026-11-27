import { test } from "node:test";
import assert from "node:assert/strict";
import type { Workspace } from "@hermione/domain";
import { backlinks } from "./backlinks";

const issue = (key: string, description: string, extra: Record<string, unknown> = {}) => ({ id: key, key, summary: `About ${key}`, description, comments: [], archived: false, ...extra });
const page = (slug: string, body: string, extra: Record<string, unknown> = {}) => ({ id: slug, slug, title: slug, body, comments: [], archived: false, ...extra });

const workspace = {
  slug: "her",
  issues: [
    issue("HER-1", "Blocked until HER-12 lands"),
    issue("HER-2", "See /w/her/pages/plan for details"),
    issue("HER-3", "", { comments: [{ id: "c", authorId: "u", body: "Same as HER-1", createdAt: "" }] }),
    issue("HER-4", "HER-1 again", { archived: true }),
  ],
  pages: [page("plan", "Work: HER-1, HER-10"), page("notes", "[the plan](/w/her/pages/plan) and /w/her/pages/planning"), page("plan-old", "/w/her/pages/plan", { status: "archived" })],
} as unknown as Workspace;

test("an issue key finds descriptions, comments and pages, not longer keys", () => {
  const found = backlinks(workspace, { issueKey: "HER-1" });
  assert.deepEqual(found.map((link) => [link.label, link.where]), [["HER-3", "comment"], ["plan", "body"]]);
});

test("a page slug finds links to it, not to pages whose slug starts the same", () => {
  const found = backlinks(workspace, { pageSlug: "plan" });
  assert.deepEqual(found.map((link) => link.label), ["HER-2", "notes"]);
  assert.equal(found[1]!.href, "/w/her/pages/notes");
});

import assert from "node:assert/strict";
import test from "node:test";
import { demoWorkspace, normalizeWorkspace } from "@hermione/domain";
import { spotlightItems } from "./spotlight";

test("Spotlight gets every live issue and page, with plain text and app paths", () => {
  const workspace = normalizeWorkspace(structuredClone(demoWorkspace));
  workspace.issues[0]!.archived = true;
  workspace.issues[1]!.description = "## Why\n\nSee [the doc](https://x.test) and **this**.\n\n```\ncode\n```";
  const items = spotlightItems([workspace]);
  const issues = items.filter((item) => item.id.includes("/issues/"));
  assert.equal(issues.length, workspace.issues.length - 1);
  assert.ok(items.every((item) => /^\/w\/[a-z0-9-]+\/(issues|pages)\/[A-Za-z0-9-]+$/.test(item.id)), "paths the app can open");
  const second = items.find((item) => item.id.endsWith(`/${workspace.issues[1]!.key}`))!;
  assert.match(second.title, new RegExp(`^${workspace.issues[1]!.key} `));
  assert.match(second.description, /: Why See the doc and this\.$/);
  assert.equal(items.filter((item) => item.id.includes("/pages/")).length, workspace.pages.filter((page) => page.status !== "archived").length);
});

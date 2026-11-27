import { test } from "node:test";
import assert from "node:assert/strict";
import type { Workspace } from "@hermione/domain";
import { forViewer, guardPrivate, setPageMeta } from "./pages";

const ctx = (actorId: string) => ({ actorId, now: "2026-11-27T00:00:00Z", id: () => "x" });
const make = () =>
  ({
    pages: [
      { id: "a", slug: "a", title: "Mine", authorId: "me", parentId: null, private: true },
      { id: "b", slug: "b", title: "Theirs", authorId: "them", parentId: null, private: true },
      { id: "c", slug: "c", title: "Under theirs", authorId: "me", parentId: "b" },
      { id: "d", slug: "d", title: "Shared", authorId: "them", parentId: null },
    ],
  }) as unknown as Workspace;

test("labels are trimmed, de-duplicated and capped", () => {
  const workspace = make();
  setPageMeta(workspace, "d", { labels: [" Design", "design", "#web", ""] }, ctx("me"));
  assert.deepEqual(workspace.pages[3]!.labels, ["Design", "web"]);
  assert.throws(() => setPageMeta(workspace, "d", { labels: Array.from({ length: 11 }, (_, i) => `l${i}`) }, ctx("me")));
  setPageMeta(workspace, "d", { labels: [] }, ctx("me"));
  assert.equal(workspace.pages[3]!.labels, undefined);
});

test("only the author makes a page private or shares it", () => {
  const workspace = make();
  assert.throws(() => setPageMeta(workspace, "d", { private: true }, ctx("me")), /Only the person who wrote/);
  setPageMeta(workspace, "a", { private: false }, ctx("me"));
  assert.equal(workspace.pages[0]!.private, undefined);
});

test("someone else's private page can't be changed or commented on", () => {
  const workspace = make();
  assert.throws(() => guardPrivate(workspace, { type: "page.update", pageId: "b" }, ctx("me")), /private/);
  assert.throws(() => guardPrivate(workspace, { type: "comment.add", target: "page", id: "b" }, ctx("me")), /private/);
  guardPrivate(workspace, { type: "page.update", pageId: "a" }, ctx("me"));
  guardPrivate(workspace, { type: "page.update", pageId: "b" }, ctx("them"));
});

test("a viewer doesn't see other people's private pages, and their subpages move up", () => {
  const view = forViewer(make(), "me");
  assert.deepEqual(view.pages.map((page) => page.id), ["a", "c", "d"]);
  assert.equal(view.pages[1]!.parentId, null);
  const same = make();
  same.pages = same.pages.filter((page) => page.id !== "b");
  assert.equal(forViewer(same, "me"), same);
});

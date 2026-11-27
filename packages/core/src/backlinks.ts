import type { Workspace } from "@hermione/domain";

export type Backlink = { kind: "issue" | "page"; id: string; label: string; title: string; href: string; where: "description" | "body" | "comment" };

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Everything that points at an issue or a page (C32): issue keys written in text, and links to
 * /pages/<slug>. Looks in issue descriptions, page bodies and comments on both; trashed and
 * archived items are left out, and nothing links to itself.
 */
export function backlinks(workspace: Workspace, target: { issueKey: string } | { pageSlug: string }): Backlink[] {
  const base = `/w/${workspace.slug}`;
  const pattern =
    "issueKey" in target
      ? new RegExp(`(?<![A-Za-z0-9-])${escape(target.issueKey)}(?![0-9])`)
      : new RegExp(`/pages/${escape(target.pageSlug)}(?![A-Za-z0-9-])`);
  const found: Backlink[] = [];
  for (const issue of workspace.issues) {
    if (issue.archived) continue;
    if ("issueKey" in target && issue.key === target.issueKey) continue;
    const where = pattern.test(issue.description ?? "") ? "description" : (issue.comments ?? []).some((comment) => pattern.test(comment.body)) ? "comment" : null;
    if (where) found.push({ kind: "issue", id: issue.id, label: issue.key, title: issue.summary, href: `${base}/issues/${issue.key}`, where });
  }
  for (const page of workspace.pages) {
    if (page.status === "archived") continue;
    if ("pageSlug" in target && page.slug === target.pageSlug) continue;
    const where = pattern.test(page.body ?? "") ? "body" : (page.comments ?? []).some((comment) => pattern.test(comment.body)) ? "comment" : null;
    if (where) found.push({ kind: "page", id: page.id, label: page.title, title: page.title, href: `${base}/pages/${page.slug}`, where });
  }
  return found;
}

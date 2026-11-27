import type { Workspace } from "@hermione/domain";

/** One entry in macOS Spotlight (C15). `id` is the app path it opens. */
export type SpotlightItem = { id: string; title: string; description: string };

/** Spotlight keeps this many at most; more would slow indexing and help no one. */
export const spotlightLimit = 5000;

/** Plain words from Markdown, for a result's second line. */
function plain(markdown: string, length: number): string {
  return markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^\s*(#{1,6}|[-*>]|\d+\.|- \[[ xX]\])\s+/gm, "")
    .replace(/[*_~`|]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, length);
}

/**
 * What Spotlight shows for these workspaces: every issue and page that isn't
 * archived or in the Trash. The index stays on this Mac; Spotlight never sends it anywhere.
 */
export function spotlightItems(workspaces: Workspace[]): SpotlightItem[] {
  const items: SpotlightItem[] = [];
  for (const workspace of workspaces) {
    const statuses = new Map(workspace.workflow.statuses.map((status) => [status.id, status.name]));
    for (const issue of workspace.issues) {
      if (issue.archived) continue;
      const about = [statuses.get(issue.statusId), workspace.name].filter(Boolean).join(" · ");
      const body = plain(issue.description ?? "", 200);
      items.push({ id: `/w/${workspace.slug}/issues/${issue.key}`, title: `${issue.key} ${issue.summary}`, description: body ? `${about}: ${body}` : about });
    }
    for (const page of workspace.pages) {
      if (page.status === "archived") continue;
      items.push({ id: `/w/${workspace.slug}/pages/${page.slug}`, title: page.title, description: [`Page in ${workspace.name}`, plain(page.body, 240)].filter(Boolean).join(": ") });
    }
  }
  return items.slice(0, spotlightLimit);
}

import "server-only";
import type { Workspace } from "@hermione/domain";
import type { PaletteItem } from "@/components/command-palette";

/** Issues and pages for ⌘K search. Loaded when the palette first opens, not on every page. */
export function searchItems(workspace: Workspace): PaletteItem[] {
  const base = `/w/${workspace.slug}`;
  return [
    ...[...workspace.issues]
      .sort((a, b) => a.number - b.number)
      .map(
        (issue): PaletteItem => ({
          kind: "issue",
          id: `issue-${issue.id}`,
          label: issue.summary,
          key: issue.key,
          type: issue.type,
          href: `${base}/issues/${issue.key}`,
          text: [issue.description, ...issue.comments.map((comment) => comment.body), issue.labels.join(" ")].join("\n").slice(0, 2000),
        }),
      ),
    ...workspace.pages.map(
      (page): PaletteItem => ({
        kind: "page",
        id: `page-${page.id}`,
        label: page.title,
        href: `${base}/pages/${page.slug}`,
        icon: page.icon ?? null,
        text: [page.body, ...page.comments.map((comment) => comment.body)].join("\n").slice(0, 6000),
      }),
    ),
  ];
}

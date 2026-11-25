import { buildPageTree, type Page, type PageNode } from "@hermione/domain";

// Pages in tree order, indented by depth, leaving out `excludeId` and everything under it.
export function parentOptions(pages: Page[], excludeId?: string) {
  const options: { id: string; label: string }[] = [];
  const walk = (nodes: PageNode[], depth: number) => {
    for (const node of nodes) {
      if (node.page.id === excludeId) continue;
      options.push({ id: node.page.id, label: `${"  ".repeat(depth)}${node.page.title}` });
      walk(node.children, depth + 1);
    }
  };
  walk(buildPageTree(pages), 0);
  return options;
}

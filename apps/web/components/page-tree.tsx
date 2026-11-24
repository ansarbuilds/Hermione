import Link from "next/link";
import { buildPageTree, type PageNode } from "@hermione/domain";
import type { Page } from "@hermione/domain";

function Nodes({ nodes, base, active }: { nodes: PageNode[]; base: string; active?: string }) {
  return (
    <ul className="tree">
      {nodes.map((node) => (
        <li key={node.page.id}>
          <Link
            href={`${base}/pages/${node.page.slug}`}
            aria-current={node.page.slug === active ? "page" : undefined}
          >
            {node.page.title}
          </Link>
          {node.children.length > 0 ? <Nodes nodes={node.children} base={base} active={active} /> : null}
        </li>
      ))}
    </ul>
  );
}

export function PageTree({ pages, base, active }: { pages: Page[]; base: string; active?: string }) {
  return (
    <nav className="tree-nav" aria-label="Pages">
      <Nodes nodes={buildPageTree(pages)} base={base} active={active} />
    </nav>
  );
}

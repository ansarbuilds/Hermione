import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Page } from "@hermione/domain";
import { Comments } from "@/components/comments";
import { Markdown } from "@/components/markdown";
import { PageTree } from "@/components/page-tree";
import { formatTimestamp } from "@/lib/format";
import { getWorkspace } from "@/lib/workspace";

type Params = { workspace: string; slug: string };

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { slug } = await params;
  return { title: slug };
}

function ancestors(pages: Page[], page: Page): Page[] {
  const byId = new Map(pages.map((item) => [item.id, item]));
  const chain: Page[] = [];
  const seen = new Set<string>();
  let parentId = page.parentId;
  while (parentId && !seen.has(parentId)) {
    seen.add(parentId);
    const parent = byId.get(parentId);
    if (!parent) break;
    chain.unshift(parent);
    parentId = parent.parentId;
  }
  return chain;
}

export default async function HandbookPage({ params }: { params: Promise<Params> }) {
  const { workspace: slug, slug: pageSlug } = await params;
  const result = await getWorkspace(slug);
  if (!result) notFound();
  const { workspace } = result;
  const page = workspace.pages.find((item) => item.slug === pageSlug);
  if (!page) notFound();

  const base = `/w/${workspace.slug}`;
  const trail = ancestors(workspace.pages, page);
  const author = workspace.users.find((user) => user.id === page.authorId);

  return (
    <article className="page">
      <div className="page-layout">
        <PageTree pages={workspace.pages} base={base} active={page.slug} />
        <div className="prose">
          <p className="eyebrow crumbs">
            <Link href={`${base}/pages`}>{workspace.space.name}</Link>
            {trail.map((item) => (
              <span key={item.id}>
                <span aria-hidden="true"> / </span>
                <Link href={`${base}/pages/${item.slug}`}>{item.title}</Link>
              </span>
            ))}
          </p>
          <h1>{page.title}</h1>
          <p className="muted">
            {author?.name ?? "Someone"} · updated {formatTimestamp(page.updatedAt)}
          </p>
          <Markdown source={page.body} />
          <h2>Comments</h2>
          <Comments comments={page.comments} users={workspace.users} />
        </div>
      </div>
    </article>
  );
}

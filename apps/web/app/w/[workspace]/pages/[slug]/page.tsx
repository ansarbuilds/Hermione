import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Page } from "@hermione/domain";
import { Comments } from "@/components/comments";
import { Markdown } from "@/components/markdown";
import { PageTree } from "@/components/page-tree";
import { formatTimestamp } from "@/lib/format";
import { readPageVersions } from "@/lib/local-store";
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

export default async function HandbookPage({
  params,
  searchParams,
}: {
  params: Promise<Params>;
  searchParams: Promise<{ version?: string }>;
}) {
  const { workspace: slug, slug: pageSlug } = await params;
  const { version } = await searchParams;
  const result = await getWorkspace(slug);
  if (!result) notFound();
  const { workspace } = result;
  const page = workspace.pages.find((item) => item.slug === pageSlug);
  if (!page) notFound();

  const base = `/w/${workspace.slug}`;
  const trail = ancestors(workspace.pages, page);
  const editable = result.source === "fixture";
  const versions = editable ? await readPageVersions(workspace.slug, page.id) : [];
  const versionNumber = version ? Number(version) : null;
  const shown =
    versionNumber && Number.isInteger(versionNumber) ? versions[versionNumber - 1] ?? null : null;
  const pageHref = `${base}/pages/${page.slug}`;
  const nameOf = (id: string) => workspace.users.find((user) => user.id === id)?.name ?? "Someone";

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
          <div className="page-title-row">
            <h1>{shown ? shown.title : page.title}</h1>
            {editable && !shown ? (
              <div className="page-actions">
                <Link href={`${pageHref}/edit`} className="button button-ghost">
                  Edit
                </Link>
                <Link href={`${base}/pages/new?parent=${page.slug}`} className="button button-ghost">
                  New subpage
                </Link>
              </div>
            ) : null}
          </div>
          {shown ? (
            <p className="version-note" role="status">
              You are looking at version {versionNumber} of {versions.length + 1}, saved by {nameOf(shown.authorId)}{" "}
              {formatTimestamp(shown.savedAt)}. <Link href={pageHref}>Back to the current version</Link>
            </p>
          ) : (
            <p className="muted">
              {nameOf(page.authorId)} · updated {formatTimestamp(page.updatedAt)}
            </p>
          )}
          <Markdown source={shown ? shown.body : page.body} />
          {versions.length > 0 ? (
            <details className="history" open={Boolean(shown)}>
              <summary>History ({versions.length + 1} versions)</summary>
              <ol reversed>
                <li>
                  {shown ? <Link href={pageHref}>Current</Link> : <strong>Current</strong>} ·{" "}
                  {nameOf(page.authorId)}, {formatTimestamp(page.updatedAt)}
                </li>
                {versions
                  .map((item, index) => ({ item, number: index + 1 }))
                  .reverse()
                  .map(({ item, number }) => (
                    <li key={number}>
                      {number === versionNumber ? (
                        <strong>Version {number}</strong>
                      ) : (
                        <Link href={`${pageHref}?version=${number}`}>Version {number}</Link>
                      )}{" "}
                      · {nameOf(item.authorId)}, {formatTimestamp(item.savedAt)}
                    </li>
                  ))}
              </ol>
            </details>
          ) : null}
          <h2>Comments</h2>
          <Comments comments={page.comments} users={workspace.users} />
        </div>
      </div>
    </article>
  );
}

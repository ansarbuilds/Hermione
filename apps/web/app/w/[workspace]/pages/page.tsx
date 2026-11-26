import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Page } from "@hermione/domain";
import { formatTimestamp } from "@/lib/format";
import { getWorkspace } from "@/lib/workspace";
import { Icon } from "@/components/icons";
import { ExampleButton } from "@/components/example-button";
import { EmptyArt } from "@/components/illustrations";

export const metadata: Metadata = { title: "Pages" };

function excerpt(body: string): string {
  const source = body.replace(/```[\s\S]*?```/g, " ");
  const line = source
    .split(/\n+/)
    .map((part) =>
      part
        .replace(/^\s*(#{1,6}|>|[-*+]|\d+\.)\s*/, "")
        .replace(/[*_`]/g, "")
        .trim(),
    )
    .find((part) => part.length > 0);
  if (!line) return "";
  return line.length > 180 ? `${line.slice(0, 177).trimEnd()}…` : line;
}

function parentPath(pages: Page[], page: Page): string | null {
  if (!page.parentId) return null;
  const byId = new Map(pages.map((item) => [item.id, item]));
  const parent = byId.get(page.parentId);
  return parent ? parent.title : null;
}

export default async function PagesIndex({
  params,
}: {
  params: Promise<{ workspace: string }>;
}) {
  const { workspace: slug } = await params;
  const result = await getWorkspace(slug);
  if (!result) notFound();
  const { workspace } = result;
  const base = `/w/${workspace.slug}`;

  const archived = workspace.pages.filter((page) => page.status === "archived");
  const pages = workspace.pages
    .filter((page) => page.status !== "archived")
    .sort((a, b) => a.position - b.position || a.title.localeCompare(b.title));

  return (
    <section className="page">
      <header className="page-header">
        <div>
          <p className="eyebrow">
            <Icon name="book" size={13} />
            Handbook
          </p>
          <h1>{workspace.space.name}</h1>
          <p className="lede">{workspace.space.description}</p>
        </div>
        {result.source === "local" ? (
          <Link href={`${base}/pages/new`} className="button">
            <Icon name="plus" size={15} strokeWidth={2.2} />
            New page
          </Link>
        ) : null}
      </header>

      {pages.length === 0 ? (
        <div className="empty-state">
          <EmptyArt kind="pages" />
          <strong>No pages yet.</strong>
          <p>Write the handbook down: how the project is built, and why the decisions were made.</p>
          {result.source === "local" ? (
            <div className="empty-actions">
              <Link href={`${base}/pages/new`} className="button button-sm">
                <Icon name="plus" size={14} /> Write the first page
              </Link>
              <ExampleButton slug={workspace.slug} kind="pages" />
            </div>
          ) : null}
        </div>
      ) : (
        <ul className="page-index">
          {pages.map((page, index) => {
            const summary = excerpt(page.body);
            const children = workspace.pages.filter((item) => item.parentId === page.id).length;
            const under = parentPath(workspace.pages, page);
            return (
              <li key={page.id} style={{ "--i": index } as React.CSSProperties}>
                <Link href={`${base}/pages/${page.slug}`}>
                  <span className="page-index-icon" data-emoji={Boolean(page.icon)} aria-hidden="true">
                    {page.icon ? page.icon : <Icon name={children > 0 ? "book" : "file"} size={18} />}
                  </span>
                  <span className="page-index-title">{page.title}</span>
                  {summary ? <span className="page-index-excerpt">{summary}</span> : null}
                  <span className="page-index-meta">
                    <span>
                      <Icon name="clock" size={12} />
                      {formatTimestamp(page.updatedAt)}
                    </span>
                    {children > 0 ? (
                      <span>
                        {children} {children === 1 ? "subpage" : "subpages"}
                      </span>
                    ) : null}
                    {under ? (
                      <span>
                        <Icon name="folder" size={12} />
                        {under}
                      </span>
                    ) : null}
                    {page.comments.length ? (
                      <span>
                        <Icon name="message" size={12} />
                        {page.comments.length}
                      </span>
                    ) : null}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {archived.length ? (
        <details className="archived-pages">
          <summary>
            <Icon name="folder" size={14} /> Archived ({archived.length})
          </summary>
          <ul className="plain-list">
            {archived.map((page) => (
              <li key={page.id}>
                <Link href={`${base}/pages/${page.slug}`}>
                  <strong>{page.title}</strong>
                  <span className="muted">Updated {formatTimestamp(page.updatedAt)}</span>
                  <Icon name="chevron-right" size={14} />
                </Link>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}

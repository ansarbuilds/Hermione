import Link from "next/link";
import { notFound } from "next/navigation";
import { can, outline, type Page } from "@hermione/domain";
import { Avatar } from "@/components/avatar";
import { Icon } from "@/components/icons";
import { CommentThread } from "@/components/issue-panels";
import { Markdown } from "@/components/markdown";
import { InlineCommenter, PageLook, PageMenu, PageExport, PageMeta, RestoreVersion, SaveAsTemplate, TableOfContents } from "@/components/page-tools";
import { PageTree } from "@/components/page-tree";
import { Backlinks } from "@/components/backlinks";
import { IssueQuery } from "@/components/issue-query";
import { treePages } from "@/lib/tree";
import { formatTimestamp } from "@/lib/format";
import type { PageVersion } from "@hermione/core";
import { markdownContext } from "@/lib/refs";
import { backlinks, currentMember, openConflict } from "@hermione/core";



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
import type { Workspace } from "@hermione/domain";

/** Shared by the Next.js page and the Vite app. */
export function WikiPageView({ workspace, pageSlug, version, versions }: { workspace: Workspace; pageSlug: string; version?: string; versions: PageVersion[] }) {
  const page = workspace.pages.find((item) => item.slug === pageSlug);
  if (!page) notFound();

  const me = currentMember(workspace);
  const editable = Boolean(me && can(me.membership, "page.edit"));
  const canComment = Boolean(me && can(me.membership, "page.comment"));
  const base = `/w/${workspace.slug}`;
  const trail = ancestors(workspace.pages, page);
  const versionNumber = version ? Number(version) : null;
  const shown = versionNumber && Number.isInteger(versionNumber) ? versions[versionNumber - 1] ?? null : null;
  const pageHref = `${base}/pages/${page.slug}`;
  const nameOf = (id: string) => workspace.users.find((user) => user.id === id)?.name ?? "Someone";
  const body = shown ? shown.body : page.body;
  const toc = outline(body);
  const refs = markdownContext(workspace);
  const users = workspace.users.map((user) => ({ id: user.id, name: user.name, handle: user.handle }));
  const anchored = page.comments.filter((comment) => comment.anchor);
  const archived = page.status === "archived";
  const words = body.split(/\s+/).filter(Boolean).length;
  const conflict = shown ? null : openConflict(versions);

  return (
    <article className="page doc-page" data-has-cover={Boolean(page.cover)}>
      <PageLook slug={workspace.slug} pageId={page.id} icon={page.icon ?? null} cover={page.cover ?? null} editable={editable && !shown} />
      <header className="page-header">
        <div>
          <p className="crumbs">
            <Link href={`${base}/pages`}>{workspace.space.name}</Link>
            {trail.map((item) => (
              <span key={item.id}>
                <span aria-hidden="true"> / </span>
                <Link href={`${base}/pages/${item.slug}`}>{item.title}</Link>
              </span>
            ))}
          </p>
          <h1>{shown ? shown.title : page.title}</h1>
          {!shown ? <PageMeta slug={workspace.slug} pageId={page.id} labels={page.labels ?? []} isPrivate={Boolean(page.private)} isAuthor={me?.user.id === page.authorId} editable={editable} /> : null}
          {archived ? (
            <p className="archived-note">
              <Icon name="folder" size={14} /> Archived. It's hidden from the page tree until you restore it.
            </p>
          ) : null}
        </div>
        {editable && !shown ? (
          <div className="page-actions">
            <Link href={`${pageHref}/edit`} className="button button-ghost">
              <Icon name="edit" size={15} />
              Edit
            </Link>
            <Link href={`${base}/pages/new?parent=${page.slug}`} className="button">
              <Icon name="plus" size={15} strokeWidth={2.2} />
              New subpage
            </Link>
            <PageExport title={page.title} body={page.body} />
            <SaveAsTemplate slug={workspace.slug} title={page.title} body={page.body} icon={page.icon ?? null} />
            <PageMenu slug={workspace.slug} pageId={page.id} archived={archived} hasChildren={workspace.pages.some((item) => item.parentId === page.id)} />
          </div>
        ) : null}
      </header>
      <div className="page-layout" data-toc={toc.length >= 3}>
        <PageTree pages={treePages(workspace.pages)} base={base} active={page.slug} slug={workspace.slug} editable={editable} />
        <div className="prose">
          {shown ? (
            <div className="version-note" role="status">
              <span>
                Version {versionNumber} of {versions.length + 1}, saved by {nameOf(shown.authorId)} {formatTimestamp(shown.savedAt)}.
              </span>
              <span className="version-actions">
                <Link href={`${pageHref}/compare?from=${versionNumber}`} className="button button-sm button-ghost">
                  Compare with current
                </Link>
                {editable ? <RestoreVersion slug={workspace.slug} pageId={page.id} version={versionNumber!} /> : null}
                <Link href={pageHref} className="button button-sm button-ghost">
                  Back to current
                </Link>
              </span>
            </div>
          ) : (
            <p className="byline">
              <Avatar name={nameOf(page.authorId)} size={26} label="" />
              <span>
                <strong>{nameOf(page.authorId)}</strong>
                <span>
                  Updated {formatTimestamp(page.updatedAt)}. {words} words, {Math.max(1, Math.round(words / 220))} min read
                </span>
              </span>
            </p>
          )}
          {conflict ? (
            <div className="version-note conflict-note" role="status">
              <span>
                <Icon name="history" size={14} /> This page was changed on two devices at the same time. Both changes are in the text below, and each device's version is kept in the history.
              </span>
              <span className="version-actions">
                <Link href={`${pageHref}/compare?from=${conflict.mine}&to=${conflict.theirs}`} className="button button-sm">
                  Compare side by side
                </Link>
              </span>
            </div>
          ) : null}
          <div data-commentable>
            <Markdown source={body} users={refs.users} issues={refs.issues} issueQuery={(query) => <IssueQuery workspace={workspace} query={query} meId={me?.user.id ?? null} />} />
          </div>
          {!shown ? <InlineCommenter slug={workspace.slug} pageId={page.id} canComment={canComment} /> : null}
          {!shown ? <Backlinks links={backlinks(workspace, { pageSlug: page.slug })} /> : null}
          {versions.length > 0 ? (
            <details className="history" open={Boolean(shown)}>
              <summary>
                <Icon name="history" size={14} />
                History ({versions.length + 1} versions)
              </summary>
              <ol reversed className="history-list">
                <li>
                  {shown ? <Link href={pageHref}>Current</Link> : <strong>Current</strong>}, by {nameOf(page.authorId)}, {formatTimestamp(page.updatedAt)}
                </li>
                {versions
                  .map((item, index) => ({ item, number: index + 1 }))
                  .reverse()
                  .map(({ item, number }) => (
                    <li key={number}>
                      {number === versionNumber ? <strong>Version {number}</strong> : <Link href={`${pageHref}?version=${number}`}>Version {number}</Link>}
                      {item.conflict ? <span className="muted"> ({item.conflict === "mine" ? "this device's side" : "the other device's side"})</span> : null}, by{" "}
                      {nameOf(item.authorId)}, {formatTimestamp(item.savedAt)}{" "}
                      <Link href={`${pageHref}/compare?from=${number}`}>compare</Link>
                    </li>
                  ))}
              </ol>
            </details>
          ) : null}
          {anchored.length ? (
            <section className="panel-section">
              <h2 className="section-title">
                <Icon name="message" size={16} />
                Comments on passages
              </h2>
              <CommentThread slug={workspace.slug} target="page" targetId={page.id} comments={page.comments} users={users} meId={me?.user.id ?? null} canComment={canComment} issues={refs.issues} anchored />
            </section>
          ) : null}
          <h2 className="section-title">
            <Icon name="message" size={16} />
            Comments
          </h2>
          {canComment ? <p className="muted tip">Tip: select any text above to comment on that passage.</p> : null}
          <CommentThread slug={workspace.slug} target="page" targetId={page.id} comments={page.comments} users={users} meId={me?.user.id ?? null} canComment={canComment} issues={refs.issues} />
        </div>
        {toc.length >= 3 ? <TableOfContents items={toc} /> : null}
      </div>
    </article>
  );
}

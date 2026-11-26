import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Icon } from "@/components/icons";
import { diffLines } from "@/lib/diff";
import { formatTimestamp } from "@/lib/format";
import { readPageVersions } from "@/lib/local-store";
import { getWorkspace } from "@/lib/workspace";

export const metadata: Metadata = { title: "Compare versions" };

type Params = { workspace: string; slug: string };

export default async function ComparePage({ params, searchParams }: { params: Promise<Params>; searchParams: Promise<{ from?: string; to?: string }> }) {
  const { workspace: slug, slug: pageSlug } = await params;
  const query = await searchParams;
  const result = await getWorkspace(slug);
  if (!result) notFound();
  const { workspace } = result;
  const page = workspace.pages.find((item) => item.slug === pageSlug);
  if (!page) notFound();
  const versions = await readPageVersions(workspace.slug, page.id);
  const current = { title: page.title, body: page.body, authorId: page.authorId, savedAt: page.updatedAt };
  const pick = (value: string | undefined, fallback: number | "current") => {
    if (!value || value === "current") return fallback === "current" ? { n: "current" as const, v: current } : { n: fallback, v: versions[fallback - 1] ?? current };
    const n = Number(value);
    return versions[n - 1] ? { n, v: versions[n - 1]! } : { n: "current" as const, v: current };
  };
  const from = pick(query.from, Math.max(1, versions.length));
  const to = pick(query.to, "current");
  const lines = diffLines(`# ${from.v.title}\n\n${from.v.body}`, `# ${to.v.title}\n\n${to.v.body}`);
  const added = lines.filter((line) => line.kind === "added").length;
  const removed = lines.filter((line) => line.kind === "removed").length;
  const label = (n: number | "current") => (n === "current" ? "Current" : `Version ${n}`);
  const nameOf = (id: string) => workspace.users.find((user) => user.id === id)?.name ?? "Someone";
  const pageHref = `/w/${workspace.slug}/pages/${page.slug}`;
  const options = [...versions.map((_, i) => i + 1), "current" as const];

  return (
    <section className="page">
      <header className="page-header">
        <div>
          <p className="crumbs">
            <Link href={`/w/${workspace.slug}/pages`}>{workspace.space.name}</Link>
            <span aria-hidden="true"> / </span>
            <Link href={pageHref}>{page.title}</Link>
          </p>
          <h1>Compare versions</h1>
          <p className="lede">
            {label(from.n)} ({nameOf(from.v.authorId)}, {formatTimestamp(from.v.savedAt)}) against {label(to.n)} ({nameOf(to.v.authorId)}, {formatTimestamp(to.v.savedAt)}).{" "}
            <span className="diff-count added">+{added}</span> <span className="diff-count removed">−{removed}</span>
          </p>
        </div>
      </header>
      <nav className="compare-pick" aria-label="Choose versions">
        <span className="muted">From</span>
        {options.map((n) => (
          <Link key={`f${n}`} className="chip" aria-current={from.n === n ? "page" : undefined} href={`${pageHref}/compare?from=${n}&to=${to.n}`}>
            {label(n)}
          </Link>
        ))}
        <Icon name="arrow-right" size={14} />
        <span className="muted">To</span>
        {options.map((n) => (
          <Link key={`t${n}`} className="chip" aria-current={to.n === n ? "page" : undefined} href={`${pageHref}/compare?from=${from.n}&to=${n}`}>
            {label(n)}
          </Link>
        ))}
      </nav>
      {versions.length === 0 ? (
        <div className="empty-state">
          <strong>This page has only one version.</strong>
          <p>Edit it and the previous text is kept here to compare.</p>
        </div>
      ) : (
        <ol className="diff" aria-label="Line changes">
          {lines.map((line, i) => (
            <li key={i} data-kind={line.kind}>
              <span className="diff-mark" aria-hidden="true">{line.kind === "added" ? "+" : line.kind === "removed" ? "−" : ""}</span>
              <span className="sr-only">{line.kind === "added" ? "Added: " : line.kind === "removed" ? "Removed: " : ""}</span>
              <code>{line.text || " "}</code>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

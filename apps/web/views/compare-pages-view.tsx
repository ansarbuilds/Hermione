import Link from "next/link";
import { notFound } from "next/navigation";
import { Icon } from "@/components/icons";
import { diffLines } from "@/lib/diff";
import { formatTimestamp } from "@/lib/format";
import type { PageVersion } from "@hermione/core";
import type { Workspace } from "@hermione/domain";

/** Shared by the Next.js page and the Vite app. */
export function ComparePagesView({ workspace, pageSlug, query, versions }: { workspace: Workspace; pageSlug: string; query: { from?: string; to?: string }; versions: PageVersion[] }) {
  const page = workspace.pages.find((item) => item.slug === pageSlug);
  if (!page) notFound();
  const current: PageVersion = { title: page.title, body: page.body, authorId: page.authorId, savedAt: page.updatedAt };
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
  const sideOf = (v: PageVersion) => (v.conflict === "mine" ? "this device" : v.conflict === "theirs" ? "the other device" : null);
  const label = (n: number | "current") => {
    if (n === "current") return "Current";
    const side = versions[n - 1] ? sideOf(versions[n - 1]!) : null;
    return side ? `Version ${n}, ${side}` : `Version ${n}`;
  };
  // Two sides of a conflict read best next to each other.
  const sideBySide = Boolean(from.v.conflict && to.v.conflict && from.v.conflict !== to.v.conflict);
  const rows: { left: string | null; right: string | null; kind: "same" | "changed" }[] = [];
  if (sideBySide) {
    for (const line of lines) {
      if (line.kind === "same") rows.push({ left: line.text, right: line.text, kind: "same" });
      else if (line.kind === "removed") rows.push({ left: line.text, right: null, kind: "changed" });
      else {
        const open = rows.findLast((row) => row.kind === "changed" && row.right === null);
        const lastSame = rows.findLastIndex((row) => row.kind === "same");
        if (open && rows.indexOf(open) > lastSame) open.right = line.text;
        else rows.push({ left: null, right: line.text, kind: "changed" });
      }
    }
  }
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
          <h1>{sideBySide ? "Written on two devices at once" : "Compare versions"}</h1>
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
      ) : sideBySide ? (
        <div className="diff-sides" role="table" aria-label="The two versions side by side">
          <div role="row" className="diff-sides-head">
            <span role="columnheader">{label(from.n)}</span>
            <span role="columnheader">{label(to.n)}</span>
          </div>
          {rows.map((row, i) => (
            <div role="row" key={i} data-kind={row.kind}>
              <code role="cell" data-empty={row.left === null}>
                {row.left === null ? <span className="sr-only">Not in this version</span> : row.left || " "}
              </code>
              <code role="cell" data-empty={row.right === null}>
                {row.right === null ? <span className="sr-only">Not in this version</span> : row.right || " "}
              </code>
            </div>
          ))}
          <p className="muted diff-sides-note">The page now holds both sides merged. Edit it to keep the wording you want; both versions stay in the history.</p>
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

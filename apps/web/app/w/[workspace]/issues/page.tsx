import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { IssueType } from "@hermione/domain";
import { IssueTable } from "@/components/issue-table";
import { typeLabel } from "@/lib/format";
import { getWorkspace } from "@/lib/workspace";

export const metadata: Metadata = { title: "Issues" };

const filters = ["all", "epic", "story", "task", "bug", "subtask"] as const;

function isIssueType(value: string | undefined): value is IssueType {
  return value === "epic" || value === "story" || value === "task" || value === "bug" || value === "subtask";
}

export default async function IssuesPage({
  params,
  searchParams,
}: {
  params: Promise<{ workspace: string }>;
  searchParams: Promise<{ type?: string }>;
}) {
  const { workspace: slug } = await params;
  const { type } = await searchParams;
  const result = await getWorkspace(slug);
  if (!result) notFound();
  const { workspace } = result;
  const selected = isIssueType(type) ? type : "all";
  const issues = workspace.issues
    .filter((issue) => selected === "all" || issue.type === selected)
    .sort((a, b) => a.number - b.number);
  const base = `/w/${workspace.slug}`;

  return (
    <section className="page">
      <header className="page-header">
        <div>
          <p className="eyebrow">{workspace.project.key}</p>
          <h1>Issues</h1>
        </div>
        {result.source === "fixture" ? (
          <Link href={`${base}/issues/new`} className="button">
            New issue
          </Link>
        ) : null}
      </header>
      <div className="filters" role="navigation" aria-label="Filter by type">
        {filters.map((filter) => {
          const href = filter === "all" ? `${base}/issues` : `${base}/issues?type=${filter}`;
          const label = filter === "all" ? "All" : typeLabel[filter];
          return (
            <Link key={filter} href={href} className="chip" aria-current={selected === filter ? "page" : undefined}>
              {label}
            </Link>
          );
        })}
      </div>
      {issues.length === 0 ? <p className="muted">No issues of that type.</p> : null}
      <IssueTable workspace={workspace} issues={issues} base={base} />
    </section>
  );
}

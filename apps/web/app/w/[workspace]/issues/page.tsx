import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { IssueType } from "@hermione/domain";
import { IssueTable } from "@/components/issue-table";
import { typeLabel } from "@/lib/format";
import { getWorkspace } from "@/lib/workspace";
import { Icon } from "@/components/icons";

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
          <p className="eyebrow">
            <Icon name="issues" size={13} />
            {workspace.project.name}
          </p>
          <h1>Issues</h1>
          <p className="lede">Every issue in the project, in key order.</p>
        </div>
        {result.source === "local" ? (
          <Link href={`${base}/issues/new`} className="button">
            <Icon name="plus" size={15} strokeWidth={2.2} />
            New issue
          </Link>
        ) : null}
      </header>
      <div className="filters" role="group" aria-label="Filter by type">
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
      {issues.length === 0 ? (
        <div className="empty-state">
          <strong>{selected === "all" ? "No issues yet." : `No ${typeLabel[selected]} issues.`}</strong>
          <p>
            {selected === "all"
              ? "Create the first issue and it will appear on the board and in this list."
              : "Pick another filter to see the rest of the workspace."}
          </p>
        </div>
      ) : (
        <IssueTable workspace={workspace} issues={issues} base={base} label="Issues" />
      )}
    </section>
  );
}

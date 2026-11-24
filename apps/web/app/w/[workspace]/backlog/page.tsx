import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { backlogIssues } from "@hermione/domain";
import { IssueTable } from "@/components/issue-table";
import { getWorkspace } from "@/lib/workspace";

export const metadata: Metadata = { title: "Backlog" };

export default async function BacklogPage({
  params,
}: {
  params: Promise<{ workspace: string }>;
}) {
  const { workspace: slug } = await params;
  const result = await getWorkspace(slug);
  if (!result) notFound();
  const { workspace } = result;
  const issues = backlogIssues(workspace);

  return (
    <section className="page">
      <header className="page-header">
        <div>
          <p className="eyebrow">Backlog</p>
          <h1>Not in {workspace.sprint?.name ?? "a sprint"}</h1>
          <p className="lede">These issues are ranked and waiting. The board shows only the active sprint.</p>
        </div>
      </header>
      {issues.length === 0 ? <p className="muted">The backlog is empty.</p> : null}
      <IssueTable workspace={workspace} issues={issues} base={`/w/${workspace.slug}`} />
    </section>
  );
}

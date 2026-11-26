import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { backlogIssues } from "@hermione/domain";
import { IssueTable } from "@/components/issue-table";
import { getWorkspace } from "@/lib/workspace";
import { Icon } from "@/components/icons";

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
          <p className="eyebrow">
            <Icon name="backlog" size={13} />
            Backlog
          </p>
          <h1>Not in {workspace.sprint?.name ?? "a sprint"}</h1>
          <p className="lede">These issues are ranked and waiting. The board shows only the active sprint.</p>
        </div>
      </header>
      {issues.length === 0 ? (
        <div className="empty-state">
          <strong>The backlog is empty.</strong>
          <p>Issues that are not planned into the active sprint will wait here.</p>
        </div>
      ) : (
        <IssueTable
          workspace={workspace}
          issues={issues}
          base={`/w/${workspace.slug}`}
          label="Backlog"
        />
      )}
    </section>
  );
}

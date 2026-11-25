import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { boardColumns } from "@hermione/domain";
import { Board, type BoardCard } from "@/components/board";
import { formatDay } from "@/lib/format";
import { getWorkspace } from "@/lib/workspace";

export const metadata: Metadata = { title: "Board" };

export default async function BoardPage({
  params,
}: {
  params: Promise<{ workspace: string }>;
}) {
  const { workspace: slug } = await params;
  const result = await getWorkspace(slug);
  if (!result) notFound();
  const { workspace, source } = result;
  const base = `/w/${workspace.slug}`;
  const users = new Map(workspace.users.map((user) => [user.id, user.name]));
  const columns = boardColumns(workspace).map((column) => ({
    status: column.status,
    issues: column.issues.map(
      (issue): BoardCard => ({
        id: issue.id,
        key: issue.key,
        summary: issue.summary,
        type: issue.type,
        priority: issue.priority,
        storyPoints: issue.storyPoints,
        statusId: issue.statusId,
        assigneeName: issue.assigneeId ? users.get(issue.assigneeId) ?? null : null,
        labels: issue.labels,
      }),
    ),
  }));

  return (
    <section className="page">
      <header className="page-header">
        <div>
          <p className="eyebrow">Board</p>
          <h1>{workspace.sprint?.name ?? "No active sprint"}</h1>
          {workspace.sprint ? <p className="lede">{workspace.sprint.goal}</p> : null}
        </div>
        {workspace.sprint ? (
          <p className="dates">
            {formatDay(workspace.sprint.startsOn)} – {formatDay(workspace.sprint.endsOn)}
          </p>
        ) : null}
      </header>
      <Board
        key={columns.map((column) => column.issues.map((issue) => issue.id).join()).join("|")}
        columns={columns}
        basePath={base}
        workspaceSlug={workspace.slug}
        canSave={source === "fixture"}
      />
    </section>
  );
}

import { toCsv } from "@/lib/csv";
import { exportStore } from "@/lib/local-store";
import { getWorkspace } from "@/lib/workspace";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ workspace: string }> }) {
  const { workspace: slug } = await params;
  const result = await getWorkspace(slug);
  if (!result) return new Response("Not found", { status: 404 });
  const format = new URL(request.url).searchParams.get("format");
  const day = new Date().toISOString().slice(0, 10);
  if (format === "csv") {
    const { workspace } = result;
    const status = new Map(workspace.workflow.statuses.map((item) => [item.id, item.name]));
    const user = new Map(workspace.users.map((item) => [item.id, item.handle]));
    const key = new Map(workspace.issues.map((item) => [item.id, item.key]));
    const sprint = new Map((workspace.sprints ?? []).map((item) => [item.id, item.name]));
    const rows = [
      ["key", "summary", "type", "status", "priority", "assignee", "reporter", "points", "labels", "sprint", "parent", "due", "created", "updated", "description"],
      ...workspace.issues.map((issue) => [
        issue.key,
        issue.summary,
        issue.type,
        status.get(issue.statusId) ?? "",
        issue.priority,
        issue.assigneeId ? user.get(issue.assigneeId) ?? "" : "",
        user.get(issue.reporterId) ?? "",
        issue.storyPoints,
        issue.labels.join("; "),
        issue.sprintId ? sprint.get(issue.sprintId) ?? "" : "",
        issue.parentId ? key.get(issue.parentId) ?? "" : "",
        issue.dueOn,
        issue.createdAt,
        issue.updatedAt,
        issue.description,
      ]),
    ];
    return new Response(toCsv(rows), {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${slug}-issues-${day}.csv"` },
    });
  }
  const store = await exportStore();
  return new Response(JSON.stringify(store, null, 2), {
    headers: { "Content-Type": "application/json", "Content-Disposition": `attachment; filename="hermione-backup-${day}.json"` },
  });
}

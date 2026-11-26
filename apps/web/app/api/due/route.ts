import { listWorkspaces, readWorkspace } from "@/lib/local-store";
import { currentMember } from "@/lib/workspace";

export const dynamic = "force-dynamic";

/** Open issues assigned to you that are due today or late, across projects. Used for desktop reminders. */
export async function GET() {
  const today = new Date().toISOString().slice(0, 10);
  const due = [];
  for (const item of await listWorkspaces()) {
    const workspace = await readWorkspace(item.slug);
    if (!workspace) continue;
    const me = currentMember(workspace);
    const done = new Set(workspace.workflow.statuses.filter((status) => status.category === "done").map((status) => status.id));
    for (const issue of workspace.issues) {
      if (issue.archived || done.has(issue.statusId) || !issue.dueOn || issue.dueOn > today) continue;
      if (me && issue.assigneeId && issue.assigneeId !== me.user.id) continue;
      due.push({ id: issue.id, key: issue.key, summary: issue.summary, overdue: issue.dueOn < today });
    }
  }
  return Response.json(due);
}

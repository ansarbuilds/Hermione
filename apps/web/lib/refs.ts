import type { Workspace } from "@hermione/domain";
import type { IssueRef } from "@/components/markdown";

/** Issue keys and people that Markdown can turn into chips and mentions. */
export function markdownContext(workspace: Workspace) {
  const statuses = new Map(workspace.workflow.statuses.map((status) => [status.id, status]));
  const issues: IssueRef[] = workspace.issues.map((issue) => {
    const status = statuses.get(issue.statusId);
    return {
      key: issue.key,
      summary: issue.summary,
      statusKey: status?.key ?? "todo",
      statusName: status?.name ?? "",
      href: `/w/${workspace.slug}/issues/${issue.key}`,
    };
  });
  const users = workspace.users.map((user) => ({ id: user.id, handle: user.handle, name: user.name }));
  // Images pasted into descriptions and comments are attachments, written as ![name](attachment:id) (C4).
  const files = new Map(workspace.issues.flatMap((issue) => (issue.attachments ?? []).map((file) => [file.id, file] as const)));
  return { issues, users, slug: workspace.slug, files };
}

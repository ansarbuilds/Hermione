import Link from "next/link";
import type { Issue, Workspace } from "@hermione/domain";
import { priorityLabel, typeLabel } from "@/lib/format";

export function IssueTable({
  workspace,
  issues,
  base,
}: {
  workspace: Workspace;
  issues: Issue[];
  base: string;
}) {
  const statusById = new Map(workspace.workflow.statuses.map((status) => [status.id, status.name]));
  const userById = new Map(workspace.users.map((user) => [user.id, user.name]));
  const issueById = new Map(workspace.issues.map((issue) => [issue.id, issue.key]));

  return (
    <div className="table-scroll">
      <table className="grid-table">
        <thead>
          <tr>
            <th>Key</th>
            <th>Summary</th>
            <th>Type</th>
            <th>Status</th>
            <th>Priority</th>
            <th>Assignee</th>
            <th>Parent</th>
            <th>Points</th>
          </tr>
        </thead>
        <tbody>
          {issues.map((issue) => {
            const status = workspace.workflow.statuses.find((item) => item.id === issue.statusId);
            return (
            <tr key={issue.id}>
              <td className="mono">
                <Link href={`${base}/issues/${issue.key}`}>{issue.key}</Link>
              </td>
              <td>
                <Link className="summary-link" href={`${base}/issues/${issue.key}`}>
                  {issue.summary}
                </Link>
              </td>
              <td>
                <span className="type" data-type={issue.type}>
                  {typeLabel[issue.type]}
                </span>
              </td>
              <td>
                <span className="status" data-status={status?.key} data-category={status?.category}>
                  {statusById.get(issue.statusId) ?? "Unknown"}
                </span>
              </td>
              <td>
                <span className="priority" data-priority={issue.priority}>
                  {priorityLabel[issue.priority]}
                </span>
              </td>
              <td>{issue.assigneeId ? userById.get(issue.assigneeId) ?? "Unknown" : "Unassigned"}</td>
              <td className="mono">{issue.parentId ? issueById.get(issue.parentId) ?? "–" : "–"}</td>
              <td>{issue.storyPoints ?? "–"}</td>
            </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

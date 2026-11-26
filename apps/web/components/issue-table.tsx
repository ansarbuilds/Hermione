import Link from "next/link";
import type { Issue, Workspace } from "@hermione/domain";
import { priorityLabel, typeLabel } from "@/lib/format";
import { Avatar } from "./avatar";
import { PriorityIcon, TypeIcon } from "./icons";

export function IssueTable({
  workspace,
  issues,
  base,
  label = "Issues",
}: {
  workspace: Workspace;
  issues: Issue[];
  base: string;
  label?: string;
}) {
  const statusById = new Map(workspace.workflow.statuses.map((status) => [status.id, status]));
  const userById = new Map(workspace.users.map((user) => [user.id, user.name]));
  const issueById = new Map(workspace.issues.map((issue) => [issue.id, issue]));

  return (
    <div className="table-scroll">
      <table className="grid-table">
        <caption className="sr-only">
          {label}, {issues.length} {issues.length === 1 ? "row" : "rows"}
        </caption>
        <thead>
          <tr>
            <th scope="col">Key</th>
            <th scope="col">Summary</th>
            <th scope="col">Type</th>
            <th scope="col">Status</th>
            <th scope="col">Priority</th>
            <th scope="col">Assignee</th>
            <th scope="col">Parent</th>
            <th scope="col">Points</th>
          </tr>
        </thead>
        <tbody>
          {issues.map((issue, index) => {
            const status = statusById.get(issue.statusId);
            const parent = issue.parentId ? issueById.get(issue.parentId) : undefined;
            return (
              <tr key={issue.id} style={{ "--i": Math.min(index, 14) } as React.CSSProperties}>
                <td className="mono">{issue.key}</td>
                <td>
                  <Link className="summary-link" href={`${base}/issues/${issue.key}`}>
                    {issue.summary}
                  </Link>
                </td>
                <td>
                  <span className="type type-with-icon" data-type={issue.type}>
                    <TypeIcon type={issue.type} />
                    {typeLabel[issue.type]}
                  </span>
                </td>
                <td>
                  <span className="status" data-status={status?.key}>
                    <span className="dot" data-status={status?.key} aria-hidden="true" />
                    {status?.name ?? "Unknown"}
                  </span>
                </td>
                <td>
                  <span className="priority priority-with-icon" data-priority={issue.priority}>
                    <PriorityIcon priority={issue.priority} />
                    {priorityLabel[issue.priority]}
                  </span>
                </td>
                <td>
                  <span className="person">
                    <Avatar
                      name={issue.assigneeId ? userById.get(issue.assigneeId) ?? "Unknown" : null}
                      size={22}
                      label=""
                    />
                    {issue.assigneeId ? userById.get(issue.assigneeId) ?? "Unknown" : <span className="muted">Unassigned</span>}
                  </span>
                </td>
                <td className="mono">
                  {parent ? <Link href={`${base}/issues/${parent.key}`}>{parent.key}</Link> : "–"}
                </td>
                <td>
                  <span className="points">{issue.storyPoints ?? "–"}</span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

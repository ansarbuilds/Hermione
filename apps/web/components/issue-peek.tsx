import Link from "next/link";
import type { Issue, Workspace } from "@hermione/domain";
import { formatDay, priorityLabel, typeLabel } from "@/lib/format";
import { Avatar } from "./avatar";
import { Icon, PriorityIcon, TypeIcon } from "./icons";
import { Markdown } from "./markdown";

/** A side panel with the essentials of one issue, opened from the board. */
export function IssuePeek({ issue, workspace, closeHref }: { issue: Issue; workspace: Workspace; closeHref: string }) {
  const base = `/w/${workspace.slug}`;
  const status = workspace.workflow.statuses.find((item) => item.id === issue.statusId);
  const person = (id: string | null) => (id ? workspace.users.find((user) => user.id === id)?.name ?? "Unknown" : null);
  const parent = issue.parentId ? workspace.issues.find((item) => item.id === issue.parentId) : undefined;
  const children = workspace.issues.filter((item) => item.parentId === issue.id && !item.archived);

  return (
    <aside className="peek" aria-label={`${issue.key} details`}>
      <Link href={closeHref} scroll={false} className="peek-scrim" aria-label="Close details" tabIndex={-1} />
      <div className="peek-panel">
        <header className="peek-head">
          <span className="crumb-issue">
            <TypeIcon type={issue.type} size={16} />
            <span className="mono">{issue.key}</span>
          </span>
          <span className="peek-actions">
            <Link href={`${base}/issues/${issue.key}`} className="button button-sm button-ghost">
              Open
              <Icon name="arrow-right" size={14} />
            </Link>
            <Link href={closeHref} scroll={false} className="icon-button" aria-label="Close details">
              <Icon name="plus" size={18} style={{ transform: "rotate(45deg)" }} />
            </Link>
          </span>
        </header>
        <h2 className="peek-title">{issue.summary}</h2>
        <dl className="peek-fields">
          <div>
            <dt>Status</dt>
            <dd>
              <span className="status" data-status={status?.key}>
                <span className="dot" data-status={status?.key} aria-hidden="true" />
                {status?.name ?? "Unknown"}
              </span>
            </dd>
          </div>
          <div>
            <dt>Type</dt>
            <dd className="type type-with-icon">
              <TypeIcon type={issue.type} />
              {typeLabel[issue.type]}
            </dd>
          </div>
          <div>
            <dt>Priority</dt>
            <dd className="priority priority-with-icon">
              <PriorityIcon priority={issue.priority} />
              {priorityLabel[issue.priority]}
            </dd>
          </div>
          <div>
            <dt>Assignee</dt>
            <dd className="person">
              <Avatar name={person(issue.assigneeId)} size={22} label="" />
              {person(issue.assigneeId) ?? "Unassigned"}
            </dd>
          </div>
          <div>
            <dt>Points</dt>
            <dd>
              <span className="points">{issue.storyPoints ?? "–"}</span>
            </dd>
          </div>
          {issue.dueOn ? (
            <div>
              <dt>Due</dt>
              <dd>{formatDay(issue.dueOn)}</dd>
            </div>
          ) : null}
          {parent ? (
            <div>
              <dt>Parent</dt>
              <dd>
                <Link className="mono" href={`${base}/board?peek=${parent.key}`} scroll={false}>
                  {parent.key}
                </Link>{" "}
                {parent.summary}
              </dd>
            </div>
          ) : null}
        </dl>
        {issue.labels.length ? (
          <ul className="labels">
            {issue.labels.map((label) => (
              <li key={label}>{label}</li>
            ))}
          </ul>
        ) : null}
        <div className="peek-body">
          {issue.description ? <Markdown source={issue.description} /> : <p className="muted">No description yet.</p>}
        </div>
        {children.length ? (
          <div className="children">
            <h2>Child issues</h2>
            <ul>
              {children.map((child) => (
                <li key={child.id}>
                  <Link href={`${base}/board?peek=${child.key}`} scroll={false}>
                    <TypeIcon type={child.type} size={14} />
                    <span className="mono">{child.key}</span> {child.summary}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        <p className="peek-foot muted">
          <Icon name="message" size={13} /> {issue.comments.length} {issue.comments.length === 1 ? "comment" : "comments"}
        </p>
      </div>
    </aside>
  );
}

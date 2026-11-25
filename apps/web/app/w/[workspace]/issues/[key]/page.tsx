import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { parseIssueKey } from "@hermione/domain";
import { Comments } from "@/components/comments";
import { Markdown } from "@/components/markdown";
import { formatDay, priorityLabel, typeLabel } from "@/lib/format";
import { getWorkspace } from "@/lib/workspace";

type Params = { workspace: string; key: string };

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { key } = await params;
  return { title: key };
}

export default async function IssuePage({ params }: { params: Promise<Params> }) {
  const { workspace: slug, key } = await params;
  const result = await getWorkspace(slug);
  if (!result) notFound();
  const { workspace } = result;
  const parsed = parseIssueKey(key);
  const issue = workspace.issues.find((item) => item.key === key);
  if (!parsed || parsed.projectKey !== workspace.project.key || !issue) notFound();

  const status = workspace.workflow.statuses.find((item) => item.id === issue.statusId);
  const people = new Map(workspace.users.map((user) => [user.id, user.name]));
  const parent = issue.parentId ? workspace.issues.find((item) => item.id === issue.parentId) : undefined;
  const children = workspace.issues.filter((item) => item.parentId === issue.id);
  const base = `/w/${workspace.slug}`;

  return (
    <article className="page issue">
      <header className="page-header">
        <div>
          <p className="eyebrow">
            <Link href={`${base}/issues`}>Issues</Link>
            <span aria-hidden="true"> / </span>
            <span className="mono">{issue.key}</span>
          </p>
          <h1>{issue.summary}</h1>
        </div>
        {result.source === "local" ? (
          <Link href={`${base}/issues/${issue.key}/edit`} className="button button-ghost">
            Edit
          </Link>
        ) : null}
      </header>
      <div className="split">
        <div className="prose">
          <Markdown source={issue.description} />
          <h2>Comments</h2>
          <Comments comments={issue.comments} users={workspace.users} />
        </div>
        <aside className="meta">
          <dl>
            <div>
              <dt>Type</dt>
              <dd>
                <span className="type" data-type={issue.type}>
                  {typeLabel[issue.type]}
                </span>
              </dd>
            </div>
            <div>
              <dt>Status</dt>
              <dd>
                <span className="status" data-status={status?.key} data-category={status?.category}>
                  {status?.name ?? "Unknown"}
                </span>
              </dd>
            </div>
            <div>
              <dt>Priority</dt>
              <dd>
                <span className="priority" data-priority={issue.priority}>
                  {priorityLabel[issue.priority]}
                </span>
              </dd>
            </div>
            <div>
              <dt>Assignee</dt>
              <dd>{issue.assigneeId ? people.get(issue.assigneeId) ?? "Unknown" : "Unassigned"}</dd>
            </div>
            <div>
              <dt>Reporter</dt>
              <dd>{people.get(issue.reporterId) ?? "Unknown"}</dd>
            </div>
            <div>
              <dt>Points</dt>
              <dd>{issue.storyPoints ?? "–"}</dd>
            </div>
            <div>
              <dt>Due</dt>
              <dd>{issue.dueOn ? formatDay(issue.dueOn) : "–"}</dd>
            </div>
            <div>
              <dt>Parent</dt>
              <dd>
                {parent ? (
                  <Link className="mono" href={`${base}/issues/${parent.key}`}>
                    {parent.key}
                  </Link>
                ) : (
                  "–"
                )}
              </dd>
            </div>
          </dl>
          {issue.labels.length > 0 ? (
            <ul className="labels">
              {issue.labels.map((label) => (
                <li key={label}>{label}</li>
              ))}
            </ul>
          ) : null}
          {children.length > 0 ? (
            <div className="children">
              <h2>Children</h2>
              <ul>
                {children.map((child) => (
                  <li key={child.id}>
                    <Link href={`${base}/issues/${child.key}`}>
                      <span className="mono">{child.key}</span> {child.summary}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </aside>
      </div>
    </article>
  );
}

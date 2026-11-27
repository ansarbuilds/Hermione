import Link from "next/link";
import { notFound } from "next/navigation";
import { can, compareRank, fieldLabel, parseIssueKey } from "@hermione/domain";
import { Avatar } from "@/components/avatar";
import { Icon, TypeIcon } from "@/components/icons";
import {
  Attachments,
  CommentThread,
  InlineSummary,
  IssueFields,
  IssueLinks,
  IssueMenu,
  IssueTabs,
  Subtasks,
  TaskToIssue,
  WorkLog,
} from "@/components/issue-panels";
import { Markdown } from "@/components/markdown";
import { Backlinks } from "@/components/backlinks";
import { formatTimestamp } from "@/lib/format";
import { issueFormOptions } from "@/lib/issue-form-options";
import { markdownContext } from "@/lib/refs";
import { aiSetFields, backlinks, currentMember, suggestTriage } from "@hermione/core";
import type { Workspace } from "@hermione/domain";

/** Shared by the Next.js page and the Vite app. */
export function IssueView({ workspace, issueKey: key }: { workspace: Workspace; issueKey: string }) {
  const parsed = parseIssueKey(key);
  const issue = workspace.issues.find((item) => item.key === key);
  const trashed = !issue ? (workspace.trash ?? []).find((item) => item.issue?.key === key) : undefined;
  if (trashed) {
    return (
      <section className="page">
        <div className="empty-state">
          <Icon name="folder" size={22} />
          <strong>{key} is in the Trash.</strong>
          <p>
            “{trashed.issue!.summary}” was deleted. It stays in the Trash for 30 days; restore it from there.
          </p>
          <div className="empty-actions">
            <Link className="button" href={`/w/${workspace.slug}/settings?section=trash`}>
              Open the Trash
            </Link>
          </div>
        </div>
      </section>
    );
  }
  if (!parsed || parsed.projectKey !== workspace.project.key || !issue) notFound();

  const me = currentMember(workspace);
  const editable = Boolean(me && can(me.membership, "issue.edit"));
  const canComment = Boolean(me && can(me.membership, "issue.comment"));
  const statuses = new Map(workspace.workflow.statuses.map((status) => [status.id, status]));
  const byId = new Map(workspace.issues.map((item) => [item.id, item]));
  const name = (id: string | null) => (id ? workspace.users.find((user) => user.id === id)?.name ?? "Unknown" : null);
  const parent = issue.parentId ? byId.get(issue.parentId) : undefined;
  const children = workspace.issues.filter((item) => item.parentId === issue.id && !item.archived).sort((a, b) => compareRank(a.rank, b.rank) || (a.id < b.id ? -1 : 1));
  const base = `/w/${workspace.slug}`;
  const options = issueFormOptions(workspace, issue.id);
  const refs = markdownContext(workspace);
  const users = workspace.users.map((user) => ({ id: user.id, name: user.name, handle: user.handle }));
  const activity = [...(issue.activity ?? [])].reverse();

  return (
    <article className="page issue" data-archived={issue.archived ? "true" : undefined}>
      <header className="page-header">
        <div>
          <p className="crumbs">
            <Link href={`${base}/issues`}>Issues</Link>
            {parent ? (
              <>
                <span aria-hidden="true"> / </span>
                <Link href={`${base}/issues/${parent.key}`} className="crumb-issue">
                  <TypeIcon type={parent.type} size={14} />
                  <span className="mono">{parent.key}</span>
                </Link>
              </>
            ) : null}
            <span aria-hidden="true"> / </span>
            <span className="crumb-issue">
              <TypeIcon type={issue.type} size={14} />
              <span className="mono">{issue.key}</span>
            </span>
          </p>
          <InlineSummary slug={workspace.slug} issueId={issue.id} issueKey={issue.key} summary={issue.summary} editable={editable} />
          {issue.archived ? (
            <p className="archived-note">
              <Icon name="folder" size={14} /> Archived. It's hidden from the board, backlog and lists until you restore it.
            </p>
          ) : null}
        </div>
        {editable ? (
          <div className="page-actions">
            <Link href={`${base}/issues/${issue.key}/edit`} className="button button-ghost">
              <Icon name="edit" size={15} />
              Edit
            </Link>
            <IssueMenu slug={workspace.slug} issueId={issue.id} issueKey={issue.key} archived={Boolean(issue.archived)} />
          </div>
        ) : null}
      </header>
      <div className="split">
        <div className="prose">
          <section className="panel-section" aria-labelledby="description-title">
            <h2 id="description-title" className="section-title">
              <Icon name="pages" size={16} />
              Description
            </h2>
            {issue.description ? (
              <Markdown source={issue.description} users={refs.users} issues={refs.issues} slug={workspace.slug} files={refs.files} taskAction={editable ? (text) => <TaskToIssue slug={workspace.slug} issueId={issue.id} text={text} /> : undefined} />
            ) : (
              <p className="muted">
                No description.{" "}
                {editable ? <Link href={`${base}/issues/${issue.key}/edit`}>Add one</Link> : null}
              </p>
            )}
          </section>
          <Backlinks links={backlinks(workspace, { issueKey: issue.key })} />
          {children.length > 0 || issue.type === "epic" || issue.type === "story" ? (
            <Subtasks
              slug={workspace.slug}
              parentId={issue.id}
              editable={editable}
              items={children.map((child) => ({
                id: child.id,
                key: child.key,
                summary: child.summary,
                type: child.type,
                done: statuses.get(child.statusId)?.category === "done",
                assigneeName: name(child.assigneeId),
              }))}
            />
          ) : null}
          <IssueLinks
            slug={workspace.slug}
            issueId={issue.id}
            editable={editable}
            issues={workspace.issues.filter((item) => item.id !== issue.id && !item.archived).map((item) => ({ id: item.id, label: `${item.key} ${item.summary}` }))}
            links={(issue.links ?? [])
              .map((link) => {
                const other = byId.get(link.issueId);
                if (!other) return null;
                const status = statuses.get(other.statusId);
                return { ...link, key: other.key, summary: other.summary, type_: other.type, statusKey: status?.key ?? "todo", statusName: status?.name ?? "" };
              })
              .filter((link): link is NonNullable<typeof link> => Boolean(link))}
          />
          <Attachments slug={workspace.slug} issueId={issue.id} files={issue.attachments ?? []} editable={editable} />
          <IssueTabs
            tabs={[
              {
                id: "comments",
                label: "Comments",
                count: issue.comments.length,
                content: (
                  <CommentThread
                    slug={workspace.slug}
                    target="issue"
                    issues={refs.issues}
                    files={refs.files}
                    targetId={issue.id}
                    comments={issue.comments}
                    users={users}
                    meId={me?.user.id ?? null}
                    canComment={canComment}
                  />
                ),
              },
              {
                id: "history",
                label: "History",
                count: activity.length,
                content: activity.length ? (
                  <ol className="activity">
                    {activity.map((entry) => (
                      <li key={entry.id}>
                        <Avatar name={name(entry.actorId)} size={22} label="" />
                        <span>
                          <strong>{name(entry.actorId) ?? "Someone"}</strong>{" "}
                          {entry.field === "created" || entry.field === "comment" || entry.field === "archived" || entry.field === "restored" || entry.field === "attachment" || entry.field === "link" || entry.field === "worklog" ? (
                            <>
                              {entry.field === "restored" ? "restored the issue" : fieldLabel[entry.field] ?? entry.field}
                              {entry.to ? <> <span className="activity-value">{entry.to}</span></> : null}
                            </>
                          ) : (
                            <>
                              changed {fieldLabel[entry.field] ?? entry.field}
                              {entry.field !== "description" ? (
                                <>
                                  {" "}
                                  <span className="activity-value from">{entry.from ?? "None"}</span>
                                  <Icon name="arrow-right" size={12} />
                                  <span className="activity-value">{entry.to ?? "None"}</span>
                                </>
                              ) : null}
                            </>
                          )}
                        </span>
                        <time dateTime={entry.at}>{formatTimestamp(entry.at)}</time>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="muted">No changes recorded yet. Edits from now on show up here.</p>
                ),
              },
              {
                id: "work",
                label: "Work log",
                count: (issue.worklogs ?? []).length,
                content: (
                  <WorkLog
                    slug={workspace.slug}
                    issueId={issue.id}
                    issueKey={issue.key}
                    estimateMinutes={issue.estimateMinutes ?? null}
                    worklogs={issue.worklogs ?? []}
                    users={users}
                    editable={editable}
                  />
                ),
              },
            ]}
          />
        </div>
        <IssueFields
          slug={workspace.slug}
          editable={editable}
          watching={Boolean(me && (issue.watcherIds ?? []).includes(me.user.id))}
          watcherCount={(issue.watcherIds ?? []).length}
          voted={Boolean(me && (issue.votes ?? []).includes(me.user.id))}
          voteCount={(issue.votes ?? []).length}
          triage={(() => {
            // Suggestions for issues made in the last two weeks and not done yet (D12).
            const category = workspace.workflow.statuses.find((status) => status.id === issue.statusId)?.category;
            if (!editable || category === "done" || Date.now() - Date.parse(issue.createdAt) > 14 * 86_400_000) return undefined;
            const found = suggestTriage(workspace, issue);
            const assignee = found.assigneeId ? workspace.users.find((user) => user.id === found.assigneeId) : undefined;
            if (!found.labels.length && !assignee && !found.priority) return undefined;
            return { labels: found.labels, assignee: assignee ? { id: assignee.id, label: assignee.name } : undefined, priority: found.priority ?? undefined, basis: found.basis };
          })()}
          aiFields={Object.fromEntries([...aiSetFields(issue)].map(([field, mark]) => [field, mark.via]))}
          customFields={(workspace.customFields ?? []).map((field) => ({ ...field, value: issue.customFields?.[field.id] ?? null }))}
          statuses={options.statuses}
          users={options.users}
          parents={options.parents}
          sprints={options.sprints}
          releases={(workspace.releases ?? []).map((release) => ({ id: release.id, label: release.name }))}
          issue={{
            id: issue.id,
            type: issue.type,
            statusId: issue.statusId,
            priority: issue.priority,
            assigneeId: issue.assigneeId,
            reporterName: name(issue.reporterId) ?? "Unknown",
            storyPoints: issue.storyPoints,
            dueOn: issue.dueOn,
            parentId: issue.parentId,
            sprintId: issue.sprintId,
            releaseId: issue.releaseId ?? null,
            labels: issue.labels,
          }}
        />
      </div>
    </article>
  );
}

"use client";
// avoid-ai-design-ignore: I2 (emoji here are reactions people pick, not interface icons)

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, ViewTransition } from "react";
import type { Attachment, Comment, IssueLink, IssueType, LinkType, Priority, Worklog } from "@hermione/domain";
import {
  addAttachments,
  addChild,
  addComment,
  addLink,
  deleteComment,
  deleteIssueAndLeave,
  deleteWorklog,
  editComment,
  logWork,
  rankIssue,
  removeAttachment,
  removeLink,
  setArchived,
  taskToIssue,
  toggleChildDone,
  toggleWatch,
  reactTo,
  voteFor,
  updateIssueField,
  type EditableField,
} from "@/app/w/[workspace]/issues/work-actions";
import { setCustomValue } from "@/app/w/[workspace]/settings/actions";
import { formatDay, formatTimestamp, priorityLabel, typeLabel } from "@/lib/format";
import { Avatar } from "./avatar";
import { AttachmentImage, AttachmentLink, isImage } from "./file-links";
import { Icon, PriorityIcon, TypeIcon } from "./icons";
import { Markdown, type IssueRef } from "./markdown";
import { MarkdownEditor } from "./markdown-editor";
import { attachTo } from "./paste-files";
import { Select } from "./select";
import { TimerButton } from "./timer";
import { toast } from "./toaster";
import { useAction } from "./use-action";

type Option = { id: string; label: string; key?: string };

function minutesText(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? (m ? `${h}h ${m}m` : `${h}h`) : `${m}m`;
}

// ----------------------------------------------------------- summary

export function InlineSummary({ slug, issueId, issueKey, summary, editable }: { slug: string; issueId: string; issueKey?: string; summary: string; editable: boolean }) {
  const title = issueKey ? (
    <ViewTransition name={`issue-${issueKey}`}>
      <span>{summary}</span>
    </ViewTransition>
  ) : (
    summary
  );
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(summary);
  const { run } = useAction();
  if (!editable) return <h1>{title}</h1>;
  if (!editing) {
    return (
      <h1>
        <button type="button" className="inline-edit" onClick={() => setEditing(true)} title="Edit summary">
          {title}
        </button>
      </h1>
    );
  }
  const save = async () => {
    setEditing(false);
    if (text.trim() && text.trim() !== summary) await run(() => updateIssueField(slug, issueId, "summary", text), "Summary saved.");
    else setText(summary);
  };
  return (
    <h1>
      <input
        className="inline-input"
        autoFocus
        aria-label="Summary"
        value={text}
        maxLength={255}
        onChange={(event) => setText(event.target.value)}
        onBlur={save}
        onKeyDown={(event) => {
          if (event.key === "Enter") (event.target as HTMLInputElement).blur();
          if (event.key === "Escape") {
            setText(summary);
            setEditing(false);
          }
        }}
      />
    </h1>
  );
}

// ----------------------------------------------------------- details

export function IssueFields({
  slug,
  issue,
  statuses,
  users,
  parents,
  sprints,
  releases,
  editable,
  watching,
  watcherCount,
  voted = false,
  voteCount = 0,
  customFields = [],
  aiFields = {},
  triage,
}: {
  slug: string;
  /** Votes (C23). */
  voted?: boolean;
  voteCount?: number;
  issue: {
    id: string;
    type: IssueType;
    statusId: string;
    priority: Priority;
    assigneeId: string | null;
    reporterName: string;
    storyPoints: number | null;
    dueOn: string | null;
    parentId: string | null;
    sprintId: string | null;
    releaseId: string | null;
    labels: string[];
  };
  statuses: Option[];
  users: Option[];
  parents: Option[];
  sprints: Option[];
  releases: Option[];
  editable: boolean;
  watching: boolean;
  watcherCount: number;
  customFields?: { id: string; name: string; type: "text" | "number" | "select" | "date"; options?: string[]; value: string | number | null }[];
  /** Fields the assistant set last, with the request that did it (D7). */
  aiFields?: Record<string, string>;
  /** Labels, assignee and priority that issues like this one had (D12). */
  triage?: { labels: string[]; assignee?: { id: string; label: string }; priority?: Priority; basis: string[] };
}) {
  const { run } = useAction();
  const save = (field: EditableField) => (value: string) => run(() => updateIssueField(slug, issue.id, field, value));
  const types: IssueType[] = ["epic", "story", "task", "bug", "subtask"];
  const priorities: Priority[] = ["highest", "high", "medium", "low", "lowest"];
  const userName = (id: string | null) => users.find((user) => user.id === id)?.label ?? null;

  const fieldOf: Record<string, string> = { Status: "statusId", Type: "type", Priority: "priority", Assignee: "assigneeId", Sprint: "sprintId", Release: "releaseId", Parent: "parentId", Points: "storyPoints", Due: "dueOn", Labels: "labels" };
  const row = (label: string, control: React.ReactNode) => (
    <div>
      <dt>
        {label}
        {aiFields[fieldOf[label] ?? ""] ? (
          <span className="ai-mark" title={`Set by ${aiFields[fieldOf[label]!]}`} aria-label={`Set by ${aiFields[fieldOf[label]!]}`}>
            <Icon name="sparkles" size={11} />
          </span>
        ) : null}
      </dt>
      <dd>{control}</dd>
    </div>
  );

  return (
    <aside className="meta">
      <div className="meta-head">
        <h2>Details</h2>
        <button
          type="button"
          className="watch-button"
          aria-pressed={watching}
          onClick={() => run(() => toggleWatch(slug, issue.id), watching ? "Stopped watching." : "Watching this issue.")}
        >
          <Icon name={watching ? "check" : "user"} size={13} />
          {watching ? "Watching" : "Watch"}
          <span className="count">{watcherCount}</span>
        </button>
        {/* Named by what it shows, so "click Vote" works in Voice Control (WCAG 2.5.3). */}
        <button type="button" className="watch-button" aria-pressed={voted} onClick={() => run(() => voteFor(slug, issue.id))}>
          <span aria-hidden="true">👍</span>
          {voted ? "Voted" : "Vote"}
          <span className="count">{voteCount}</span>
          <span className="sr-only"> vote{voteCount === 1 ? "" : "s"}</span>
        </button>
      </div>
      <dl>
        {row(
          "Status",
          <Select
            className="field-select"
            label="Status"
            value={issue.statusId}
            onChange={save("statusId")}
            options={statuses.map((status) => ({ value: status.id, label: status.label, icon: <span className="dot" data-status={status.key} /> }))}
          />,
        )}
        {row(
          "Type",
          <Select
            className="field-select"
            label="Type"
            value={issue.type}
            onChange={save("type")}
            options={types.map((type) => ({ value: type, label: typeLabel[type], icon: <TypeIcon type={type} /> }))}
          />,
        )}
        {row(
          "Priority",
          <Select
            className="field-select"
            label="Priority"
            value={issue.priority}
            onChange={save("priority")}
            options={priorities.map((priority) => ({ value: priority, label: priorityLabel[priority], icon: <PriorityIcon priority={priority} /> }))}
          />,
        )}
        {row(
          "Assignee",
          <Select
            className="field-select"
            label="Assignee"
            value={issue.assigneeId ?? ""}
            onChange={save("assigneeId")}
            options={[
              { value: "", label: "Unassigned", icon: <Avatar name={null} size={20} /> },
              ...users.map((user) => ({ value: user.id, label: user.label, icon: <Avatar name={user.label} size={20} label="" /> })),
            ]}
          />,
        )}
        {row(
          "Reporter",
          <span className="person field-static">
            <Avatar name={issue.reporterName} size={20} label="" />
            {issue.reporterName}
          </span>,
        )}
        {row(
          "Sprint",
          <Select
            className="field-select"
            label="Sprint"
            value={issue.sprintId ?? ""}
            onChange={save("sprintId")}
            options={[{ value: "", label: "Backlog", icon: <Icon name="backlog" /> }, ...sprints.map((sprint) => ({ value: sprint.id, label: sprint.label, icon: <Icon name="target" /> }))]}
          />,
        )}
        {row(
          "Release",
          <Select
            className="field-select"
            label="Release"
            value={issue.releaseId ?? ""}
            onChange={save("releaseId")}
            options={[{ value: "", label: "None", icon: <Icon name="flag" /> }, ...releases.map((release) => ({ value: release.id, label: release.label, icon: <Icon name="flag" /> }))]}
          />,
        )}
        {row(
          "Parent",
          <Select
            className="field-select"
            label="Parent"
            value={issue.parentId ?? ""}
            onChange={save("parentId")}
            options={[{ value: "", label: "None" }, ...parents.map((parent) => ({ value: parent.id, label: parent.label }))]}
          />,
        )}
        {row("Points", <InlineValue label="Story points" value={issue.storyPoints?.toString() ?? ""} type="number" onSave={save("storyPoints")} editable={editable} />)}
        {row("Due", <InlineValue label="Due date" value={issue.dueOn ?? ""} type="date" display={issue.dueOn ? formatDay(issue.dueOn) : ""} onSave={save("dueOn")} editable={editable} />)}
        {row("Labels", <InlineValue label="Labels" value={issue.labels.join(", ")} placeholder="design, api" onSave={save("labels")} editable={editable} />)}
        {customFields.map((field) =>
          row(
            field.name,
            field.type === "select" ? (
              <Select
                className="field-select"
                label={field.name}
                value={field.value === null ? "" : String(field.value)}
                onChange={(value) => run(() => setCustomValue(slug, issue.id, field.id, value))}
                options={[{ value: "", label: "None" }, ...(field.options ?? []).map((option) => ({ value: option, label: option }))]}
              />
            ) : (
              <InlineValue
                label={field.name}
                value={field.value === null ? "" : String(field.value)}
                type={field.type === "number" ? "number" : field.type === "date" ? "date" : "text"}
                display={field.type === "date" && field.value ? formatDay(String(field.value)) : undefined}
                onSave={(value) => run(() => setCustomValue(slug, issue.id, field.id, value))}
                editable={editable}
              />
            ),
          ),
        )}
      </dl>
      {triage ? (
        <div className="triage" aria-label="Suggestions">
          <p className="triage-head">
            <Icon name="sparkles" size={12} /> Suggested{triage.basis.length ? <span className="muted" title={`From ${triage.basis.join(", ")}`}> from {triage.basis.length} similar issue{triage.basis.length === 1 ? "" : "s"}</span> : null}
          </p>
          <div className="triage-chips">
            {triage.labels.map((label) => (
              <button key={label} type="button" className="chip-button" onClick={() => void run(() => updateIssueField(slug, issue.id, "labels", [...issue.labels, label].join(", ")), `Labelled ${label}.`)}>
                + {label}
              </button>
            ))}
            {triage.assignee ? (
              <button type="button" className="chip-button" onClick={() => void run(() => updateIssueField(slug, issue.id, "assigneeId", triage.assignee!.id), `Assigned to ${triage.assignee!.label}.`)}>
                <Avatar name={triage.assignee.label} size={16} label="" /> {triage.assignee.label}
              </button>
            ) : null}
            {triage.priority ? (
              <button type="button" className="chip-button" onClick={() => void run(() => updateIssueField(slug, issue.id, "priority", triage.priority!), `Priority set to ${priorityLabel[triage.priority!]}.`)}>
                <PriorityIcon priority={triage.priority} /> {priorityLabel[triage.priority]}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
      {userName(issue.assigneeId) === null && editable ? <p className="meta-hint">Tip: press an empty field to fill it.</p> : null}
    </aside>
  );
}

function InlineValue({
  label,
  value,
  display,
  type = "text",
  placeholder,
  onSave,
  editable,
}: {
  label: string;
  value: string;
  display?: string;
  type?: string;
  placeholder?: string;
  onSave: (value: string) => Promise<unknown>;
  editable: boolean;
}) {
  const [editing, setEditing] = useState(false);
  if (!editing) {
    return (
      <button type="button" className="field-static field-button" disabled={!editable} onClick={() => setEditing(true)} aria-label={`${label}: ${(display ?? value) || "none"}. Edit`}>
        {(display ?? value) ? <span>{display ?? value}</span> : <span className="muted">None</span>}
      </button>
    );
  }
  return (
    <input
      className="inline-field"
      type={type}
      autoFocus
      aria-label={label}
      defaultValue={value}
      placeholder={placeholder}
      onBlur={async (event) => {
        setEditing(false);
        if (event.target.value !== value) await onSave(event.target.value);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") (event.target as HTMLInputElement).blur();
        if (event.key === "Escape") setEditing(false);
      }}
    />
  );
}

// ----------------------------------------------------------- comments

const reactionChoices = ["👍", "👎", "❤️", "🎉", "😄", "👀", "🚀"];

/** Emoji reactions under a comment (C23). */
function Reactions({ comment, meId, names, canReact, onToggle }: { comment: Comment; meId: string | null; names: (id: string) => string; canReact: boolean; onToggle: (emoji: string) => void }) {
  const [picking, setPicking] = useState(false);
  const given = Object.entries(comment.reactions ?? {}).filter(([, people]) => people.length);
  if (!given.length && !canReact) return null;
  return (
    <div className="reactions">
      {given.map(([emoji, people]) => {
        const mine = Boolean(meId && people.includes(meId));
        const who = people.map(names).join(", ");
        return (
          <button key={emoji} type="button" className="reaction" aria-pressed={mine} disabled={!canReact} title={who} aria-label={`${emoji} ${people.length}: ${who}${canReact ? (mine ? ". Remove yours" : ". Add yours") : ""}`} onClick={() => onToggle(emoji)}>
            <span aria-hidden="true">{emoji}</span>
            <span className="count">{people.length}</span>
          </button>
        );
      })}
      {canReact ? (
        picking ? (
          <span className="reaction-picker" role="group" aria-label="Pick a reaction">
            {reactionChoices.map((emoji) => (
              <button
                key={emoji}
                type="button"
                aria-label={`React with ${emoji}`}
                onClick={() => {
                  setPicking(false);
                  onToggle(emoji);
                }}
              >
                {emoji}
              </button>
            ))}
            <button type="button" aria-label="Close" onClick={() => setPicking(false)}>
              <Icon name="plus" size={12} style={{ transform: "rotate(45deg)" }} />
            </button>
          </span>
        ) : (
          <button type="button" className="reaction reaction-add" aria-label="Add a reaction" onClick={() => setPicking(true)}>
            <Icon name="plus" size={12} />
            <span aria-hidden="true">🙂</span>
          </button>
        )
      ) : null}
    </div>
  );
}

export function CommentThread({
  slug,
  target,
  targetId,
  comments,
  users,
  meId,
  canComment,
  anchored = false,
  issues,
  files,
}: {
  issues?: IssueRef[];
  /** Attachments, for images pasted into comments. */
  files?: Map<string, Attachment>;
  slug: string;
  target: "issue" | "page";
  targetId: string;
  comments: Comment[];
  users: { id: string; name: string; handle: string }[];
  meId: string | null;
  canComment: boolean;
  anchored?: boolean;
}) {
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const [confirming, setConfirming] = useState<string | null>(null);
  const { run, pending } = useAction();
  const name = (id: string) => users.find((user) => user.id === id)?.name ?? "Someone";
  const list = comments.filter((comment) => (anchored ? Boolean(comment.anchor) : !comment.anchor));

  async function submit() {
    if (!draft.trim()) return;
    const result = await run(() => addComment(slug, target, targetId, draft), "Comment added.");
    if (result) setDraft("");
  }

  return (
    <div className="thread">
      {list.length === 0 ? <p className="muted">No comments yet.</p> : null}
      <ol className="comments">
        {list.map((comment) => (
          <li key={comment.id} id={`comment-${comment.id}`}>
            <div className="comment-meta">
              <Avatar name={name(comment.authorId)} size={28} label="" />
              <strong>{name(comment.authorId)}</strong>
              <time dateTime={comment.createdAt}>{formatTimestamp(comment.createdAt)}</time>
              {comment.editedAt ? <span className="muted">(edited)</span> : null}
              {comment.authorId === meId && editing !== comment.id ? (
                <span className="comment-tools">
                  <button type="button" onClick={() => { setEditing(comment.id); setEditText(comment.body); }}>Edit</button>
                  {confirming === comment.id ? (
                    <>
                      <button type="button" className="danger" onClick={() => run(() => deleteComment(slug, target, targetId, comment.id), "Comment deleted.")}>
                        Delete for good
                      </button>
                      <button type="button" onClick={() => setConfirming(null)}>Keep</button>
                    </>
                  ) : (
                    <button type="button" onClick={() => setConfirming(comment.id)}>Delete</button>
                  )}
                </span>
              ) : null}
            </div>
            {comment.anchor ? <blockquote className="comment-anchor">{comment.anchor}</blockquote> : null}
            {editing === comment.id ? (
              <div className="composer">
                <MarkdownEditor label="Edit comment" value={editText} onChange={setEditText} rows={4} autoFocus people={users} />
                <div className="composer-actions">
                  <button
                    type="button"
                    className="button button-sm"
                    onClick={async () => {
                      const ok = await run(() => editComment(slug, target, targetId, comment.id, editText), "Comment saved.");
                      if (ok) setEditing(null);
                    }}
                  >
                    Save
                  </button>
                  <button type="button" className="button button-sm button-ghost" onClick={() => setEditing(null)}>
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <Markdown source={comment.body} users={users} issues={issues} slug={slug} files={files} />
            )}
            <Reactions comment={comment} meId={meId} names={name} canReact={canComment} onToggle={(emoji) => run(() => reactTo(slug, target, targetId, comment.id, emoji))} />
          </li>
        ))}
      </ol>
      {canComment && !anchored ? (
        <div className="composer">
          <MarkdownEditor
            label="Add a comment"
            value={draft}
            onChange={setDraft}
            rows={3}
            people={users}
            onFiles={target === "issue" ? attachTo(slug, targetId) : undefined}
            placeholder={target === "issue" ? "Add a comment… @name to mention, paste a screenshot. ⌘↵ to send." : "Add a comment… Use @name to mention someone. ⌘↵ to send."}
            onKeyDown={(event) => {
              if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                event.preventDefault();
                void submit();
              }
            }}
          />
          <div className="composer-actions">
            <button type="button" className="button button-sm" disabled={pending || !draft.trim()} onClick={submit}>
              Comment
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

// ----------------------------------------------------------- subtasks

/** "Make an issue" beside an open to-do line in a description (C21). */
export function TaskToIssue({ slug, issueId, text }: { slug: string; issueId: string; text: string }) {
  const { run, pending } = useAction();
  return (
    <button
      type="button"
      className="task-to-issue"
      disabled={pending}
      aria-label={`Make “${text}” an issue`}
      title="Make this an issue"
      onClick={async () => {
        const key = await run(() => taskToIssue(slug, issueId, text));
        if (key && key.ok) toast({ message: `${key.value} created from the list.`, tone: "success" });
      }}
    >
      <Icon name="plus" size={12} /> Issue
    </button>
  );
}

export function Subtasks({
  slug,
  parentId,
  items,
  editable,
}: {
  slug: string;
  parentId: string;
  items: { id: string; key: string; summary: string; type: IssueType; done: boolean; assigneeName: string | null }[];
  editable: boolean;
}) {
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState("");
  const { run } = useAction();
  const doneCount = items.filter((item) => item.done).length;
  const percent = items.length ? Math.round((doneCount / items.length) * 100) : 0;
  return (
    <section className="panel-section" aria-labelledby="children-title">
      <div className="panel-head">
        <h2 id="children-title" className="section-title">
          <Icon name="layers" size={16} />
          Child issues
        </h2>
        {items.length ? (
          <span className="panel-progress">
            <span className="progress" aria-hidden="true">
              <span style={{ width: `${percent}%` }} />
            </span>
            {doneCount} of {items.length} done
          </span>
        ) : null}
      </div>
      {items.length ? (
        <ul className="checklist">
          {items.map((item, index) => (
            <li key={item.id} data-done={item.done}>
              <input
                type="checkbox"
                checked={item.done}
                disabled={!editable}
                aria-label={`${item.key} done`}
                onChange={(event) => run(() => toggleChildDone(slug, item.id, event.target.checked))}
              />
              <TypeIcon type={item.type} size={14} />
              <Link href={`/w/${slug}/issues/${item.key}`} className="mono">
                {item.key}
              </Link>
              <span className="checklist-text">{item.summary}</span>
              <Avatar name={item.assigneeName} size={20} label="" />
              {editable && items.length > 1 ? (
                <span className="reorder">
                  <button type="button" className="icon-button small" aria-label={`Move ${item.key} up`} disabled={index === 0} onClick={() => run(() => rankIssue(slug, item.id, items[index - 1]!.id, items.map((other) => other.id)))}>
                    <Icon name="chevron-down" size={14} style={{ transform: "rotate(180deg)" }} />
                  </button>
                  <button type="button" className="icon-button small" aria-label={`Move ${item.key} down`} disabled={index === items.length - 1} onClick={() => run(() => rankIssue(slug, item.id, items[index + 2]?.id ?? null, items.map((other) => other.id)))}>
                    <Icon name="chevron-down" size={14} />
                  </button>
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">No child issues.</p>
      )}
      {editable ? (
        adding ? (
          <form
            className="inline-add"
            onSubmit={async (event) => {
              event.preventDefault();
              const ok = await run(() => addChild(slug, parentId, text), "Child issue added.");
              if (ok) setText("");
            }}
          >
            <input autoFocus value={text} onChange={(event) => setText(event.target.value)} placeholder="Summary of the child issue" aria-label="Child issue summary" />
            <button type="submit" className="button button-sm">Add</button>
            <button type="button" className="button button-sm button-ghost" onClick={() => setAdding(false)}>Done</button>
          </form>
        ) : (
          <button type="button" className="add-card" onClick={() => setAdding(true)}>
            <Icon name="plus" size={14} strokeWidth={2.2} />
            Add a child issue
          </button>
        )
      ) : null}
    </section>
  );
}

// ----------------------------------------------------------- links

const linkTypes: { value: LinkType; label: string }[] = [
  { value: "blocks", label: "blocks" },
  { value: "is_blocked_by", label: "is blocked by" },
  { value: "relates", label: "relates to" },
  { value: "duplicates", label: "duplicates" },
  { value: "is_duplicated_by", label: "is duplicated by" },
];

export function IssueLinks({
  slug,
  issueId,
  links,
  issues,
  editable,
}: {
  slug: string;
  issueId: string;
  links: (IssueLink & { key: string; summary: string; type_: IssueType; statusKey: string; statusName: string })[];
  issues: { id: string; label: string }[];
  editable: boolean;
}) {
  const [adding, setAdding] = useState(false);
  const [type, setType] = useState<LinkType>("relates");
  const [other, setOther] = useState("");
  const { run } = useAction();
  const groups = linkTypes.map((t) => ({ ...t, items: links.filter((link) => link.type === t.value) })).filter((group) => group.items.length);
  return (
    <section className="panel-section" aria-labelledby="links-title">
      <div className="panel-head">
        <h2 id="links-title" className="section-title">
          <Icon name="link" size={16} />
          Linked issues
        </h2>
        {editable && !adding ? (
          <button type="button" className="text-button" onClick={() => setAdding(true)}>
            <Icon name="plus" size={13} /> Link an issue
          </button>
        ) : null}
      </div>
      {groups.length === 0 && !adding ? <p className="muted">Nothing linked.</p> : null}
      {groups.map((group) => (
        <div key={group.value} className="link-group">
          <h3>{group.label}</h3>
          <ul className="checklist">
            {group.items.map((link) => (
              <li key={link.issueId}>
                <TypeIcon type={link.type_} size={14} />
                <Link href={`/w/${slug}/issues/${link.key}`} className="mono">
                  {link.key}
                </Link>
                <span className="checklist-text">{link.summary}</span>
                <span className="status" data-status={link.statusKey}>
                  {link.statusName}
                </span>
                {editable ? (
                  <button type="button" className="icon-button small" aria-label={`Remove link to ${link.key}`} onClick={() => run(() => removeLink(slug, issueId, link.type, link.issueId), "Link removed.")}>
                    <Icon name="plus" size={14} style={{ transform: "rotate(45deg)" }} />
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ))}
      {adding ? (
        <div className="inline-add">
          <Select label="Link type" value={type} onChange={(value) => setType(value as LinkType)} options={linkTypes} />
          <Select label="Issue to link" value={other} onChange={setOther} options={[{ value: "", label: "Pick an issue…" }, ...issues.map((issue) => ({ value: issue.id, label: issue.label }))]} className="grow" />
          <button
            type="button"
            className="button button-sm"
            disabled={!other}
            onClick={async () => {
              const ok = await run(() => addLink(slug, issueId, type, other), "Linked.");
              if (ok) {
                setOther("");
                setAdding(false);
              }
            }}
          >
            Link
          </button>
          <button type="button" className="button button-sm button-ghost" onClick={() => setAdding(false)}>
            Cancel
          </button>
        </div>
      ) : null}
    </section>
  );
}

// ----------------------------------------------------------- work log

export function WorkLog({
  slug,
  issueId,
  issueKey,
  estimateMinutes,
  worklogs,
  users,
  editable,
}: {
  slug: string;
  issueId: string;
  issueKey?: string;
  estimateMinutes: number | null;
  worklogs: Worklog[];
  users: { id: string; name: string }[];
  editable: boolean;
}) {
  const [spent, setSpent] = useState("");
  const [note, setNote] = useState("");
  const [estimate, setEstimate] = useState(estimateMinutes ? minutesText(estimateMinutes) : "");
  const { run } = useAction();
  const total = worklogs.reduce((sum, item) => sum + item.minutes, 0);
  const percent = estimateMinutes ? Math.min(100, Math.round((total / estimateMinutes) * 100)) : 0;
  const over = estimateMinutes ? total > estimateMinutes : false;
  const name = (id: string) => users.find((user) => user.id === id)?.name ?? "Someone";
  return (
    <div className="worklog">
      <div className="time-summary">
        <div>
          <span className="stat-label">Logged</span>
          <span className="stat-value">{minutesText(total)}</span>
        </div>
        <div>
          <span className="stat-label">Estimate</span>
          {editable ? (
            <input
              className="inline-field small"
              value={estimate}
              placeholder="e.g. 4h"
              aria-label="Original estimate"
              onChange={(event) => setEstimate(event.target.value)}
              onBlur={() => run(() => updateIssueField(slug, issueId, "estimateMinutes", estimate))}
            />
          ) : (
            <span className="stat-value">{estimateMinutes ? minutesText(estimateMinutes) : "None"}</span>
          )}
        </div>
        <div>
          <span className="stat-label">Remaining</span>
          <span className="stat-value">{estimateMinutes ? minutesText(Math.max(0, estimateMinutes - total)) : "–"}</span>
        </div>
      </div>
      {estimateMinutes ? (
        <span className="progress" role="img" data-over={over} aria-label={`${percent}% of the estimate used`}>
          <span style={{ width: `${percent}%` }} />
        </span>
      ) : null}
      {editable ? (
        <form
          className="inline-add"
          onSubmit={async (event) => {
            event.preventDefault();
            const ok = await run(() => logWork(slug, issueId, spent, note), "Time logged.");
            if (ok) {
              setSpent("");
              setNote("");
            }
          }}
        >
          <input value={spent} onChange={(event) => setSpent(event.target.value)} placeholder="1h 30m" aria-label="Time spent" className="narrow" />
          <input value={note} onChange={(event) => setNote(event.target.value)} placeholder="What did you work on?" aria-label="Work description" className="grow" />
          <button type="submit" className="button button-sm" disabled={!spent.trim()}>
            Log time
          </button>
          {issueKey ? <TimerButton slug={slug} issueId={issueId} issueKey={issueKey} /> : null}
        </form>
      ) : null}
      {worklogs.length ? (
        <ol className="worklog-list">
          {[...worklogs].reverse().map((item) => (
            <li key={item.id}>
              <Avatar name={name(item.authorId)} size={22} label="" />
              <strong>{minutesText(item.minutes)}</strong>
              <span className="checklist-text">{item.note || <span className="muted">No note</span>}</span>
              <time className="muted" dateTime={item.loggedAt}>{formatTimestamp(item.loggedAt)}</time>
              {editable ? (
                <button type="button" className="icon-button small" aria-label="Delete this entry" onClick={() => run(() => deleteWorklog(slug, issueId, item.id), "Entry removed.")}>
                  <Icon name="plus" size={14} style={{ transform: "rotate(45deg)" }} />
                </button>
              ) : null}
            </li>
          ))}
        </ol>
      ) : (
        <p className="muted">No time logged yet.</p>
      )}
    </div>
  );
}

// ----------------------------------------------------------- attachments

function bytes(size: number) {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

export function Attachments({ slug, issueId, files, editable }: { slug: string; issueId: string; files: Attachment[]; editable: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const { run, pending } = useAction();
  async function upload(list: FileList | null) {
    if (!list || list.length === 0) return;
    const form = new FormData();
    for (const file of Array.from(list)) form.append("files", file);
    await run(() => addAttachments(slug, issueId, form), list.length === 1 ? "File attached." : `${list.length} files attached.`);
    if (input.current) input.current.value = "";
  }
  return (
    <section className="panel-section" aria-labelledby="files-title">
      <div className="panel-head">
        <h2 id="files-title" className="section-title">
          <Icon name="file" size={16} />
          Attachments
        </h2>
      </div>
      {files.length ? (
        <ul className="attachments">
          {files.map((file) => {
            return (
              <li key={file.id}>
                <AttachmentLink slug={slug} file={file} className="attachment-thumb">
                  {isImage(file) ? <AttachmentImage slug={slug} file={file} /> : <Icon name="file" size={26} />}
                </AttachmentLink>
                <span className="attachment-meta">
                  <AttachmentLink slug={slug} file={file} download>
                    {file.name}
                  </AttachmentLink>
                  <span className="muted">{bytes(file.size)}</span>
                </span>
                {editable ? (
                  <button type="button" className="icon-button small" aria-label={`Remove ${file.name}`} onClick={() => run(() => removeAttachment(slug, issueId, file.id), "Attachment removed.")}>
                    <Icon name="plus" size={14} style={{ transform: "rotate(45deg)" }} />
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
      {editable ? (
        <label
          className="dropzone"
          data-over={over}
          onDragOver={(event) => {
            event.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(event) => {
            event.preventDefault();
            setOver(false);
            void upload(event.dataTransfer.files);
          }}
        >
          <input ref={input} type="file" multiple className="sr-only" onChange={(event) => upload(event.target.files)} />
          <Icon name="plus" size={16} />
          {pending ? "Uploading…" : "Drop files here or choose them (15 MB each)"}
        </label>
      ) : files.length === 0 ? (
        <p className="muted">No attachments.</p>
      ) : null}
    </section>
  );
}

// ----------------------------------------------------------- tabs

export function IssueTabs({ tabs }: { tabs: { id: string; label: string; count?: number; content: React.ReactNode }[] }) {
  const [active, setActive] = useState(tabs[0]?.id);
  return (
    <section className="issue-tabs">
      <div role="tablist" className="tabs" aria-label="Issue activity">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            role="tab"
            type="button"
            id={`tab-${tab.id}`}
            aria-selected={active === tab.id}
            aria-controls={`panel-${tab.id}`}
            onClick={() => setActive(tab.id)}
          >
            {tab.label}
            {tab.count !== undefined ? <span className="count">{tab.count}</span> : null}
          </button>
        ))}
      </div>
      {tabs.map((tab) => (
        <div key={tab.id} role="tabpanel" id={`panel-${tab.id}`} aria-labelledby={`tab-${tab.id}`} hidden={active !== tab.id}>
          {tab.content}
        </div>
      ))}
    </section>
  );
}

// ----------------------------------------------------------- danger zone

export function IssueMenu({ slug, issueId, issueKey, archived }: { slug: string; issueId: string; issueKey: string; archived: boolean }) {
  const [confirm, setConfirm] = useState(false);
  const router = useRouter();
  const { run } = useAction();
  return (
    <div className="issue-menu">
      <button
        type="button"
        className="button button-ghost"
        onClick={() => run(() => setArchived(slug, [issueId], !archived), archived ? `${issueKey} restored.` : `${issueKey} archived.`)}
      >
        <Icon name={archived ? "history" : "folder"} size={15} />
        {archived ? "Restore" : "Archive"}
      </button>
      {confirm ? (
        <span className="confirm" role="alert">
          Move {issueKey} to the Trash? It stays there 30 days.
          <button
            type="button"
            className="button button-danger button-sm"
            onClick={async () => {
              // Leave first, so the page doesn't show the issue as missing while it goes.
              router.push(`/w/${slug}/issues`);
              await run(() => deleteIssueAndLeave(slug, issueId), `${issueKey} moved to the Trash.`);
            }}
          >
            Delete
          </button>
          <button type="button" className="button button-ghost button-sm" onClick={() => setConfirm(false)}>
            Keep it
          </button>
        </span>
      ) : (
        <button type="button" className="button button-ghost danger-text" onClick={() => setConfirm(true)}>
          Delete
        </button>
      )}
    </div>
  );
}

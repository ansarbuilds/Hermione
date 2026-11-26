import { mentions, type Workspace } from "@hermione/domain";

export type Notice = {
  id: string;
  at: string;
  actorId: string;
  kind: "mention" | "comment" | "assigned" | "status";
  title: string;
  target: string;
  href: string;
  excerpt: string | null;
};

/** What happened that the person should know about, newest first. Their own actions are left out. */
export function inbox(workspace: Workspace, meId: string): Notice[] {
  const me = workspace.users.find((user) => user.id === meId);
  if (!me) return [];
  const notices: Notice[] = [];
  const base = `/w/${workspace.slug}`;
  const clip = (text: string) => (text.length > 160 ? `${text.slice(0, 157)}…` : text);

  for (const issue of workspace.issues) {
    if (issue.archived) continue;
    const watching = (issue.watcherIds ?? []).includes(meId) || issue.assigneeId === meId || issue.reporterId === meId;
    const href = `${base}/issues/${issue.key}`;
    for (const comment of issue.comments) {
      if (comment.authorId === meId) continue;
      const mentioned = mentions(comment.body).includes(me.handle.toLowerCase());
      if (mentioned || watching) {
        notices.push({
          id: `c-${comment.id}`,
          at: comment.createdAt,
          actorId: comment.authorId,
          kind: mentioned ? "mention" : "comment",
          title: mentioned ? "mentioned you" : "commented",
          target: `${issue.key} ${issue.summary}`,
          href: `${href}#comment-${comment.id}`,
          excerpt: clip(comment.body),
        });
      }
    }
    for (const entry of issue.activity ?? []) {
      if (entry.actorId === meId) continue;
      if (entry.field === "assigneeId" && entry.to === me.name) {
        notices.push({ id: `a-${entry.id}`, at: entry.at, actorId: entry.actorId, kind: "assigned", title: "assigned you", target: `${issue.key} ${issue.summary}`, href, excerpt: null });
      } else if (entry.field === "statusId" && watching) {
        notices.push({ id: `s-${entry.id}`, at: entry.at, actorId: entry.actorId, kind: "status", title: `moved it to ${entry.to}`, target: `${issue.key} ${issue.summary}`, href, excerpt: null });
      }
    }
    if (mentions(issue.description).includes(me.handle.toLowerCase()) && issue.reporterId !== meId) {
      notices.push({ id: `d-${issue.id}`, at: issue.createdAt, actorId: issue.reporterId, kind: "mention", title: "mentioned you", target: `${issue.key} ${issue.summary}`, href, excerpt: null });
    }
  }
  for (const page of workspace.pages) {
    const href = `${base}/pages/${page.slug}`;
    for (const comment of page.comments) {
      if (comment.authorId === meId) continue;
      const mentioned = mentions(comment.body).includes(me.handle.toLowerCase());
      if (mentioned || page.authorId === meId) {
        notices.push({
          id: `p-${comment.id}`,
          at: comment.createdAt,
          actorId: comment.authorId,
          kind: mentioned ? "mention" : "comment",
          title: mentioned ? "mentioned you" : "commented on your page",
          target: page.title,
          href,
          excerpt: clip(comment.body),
        });
      }
    }
  }
  return notices.sort((a, b) => b.at.localeCompare(a.at));
}

export function unreadCount(workspace: Workspace, meId: string): number {
  const since = workspace.inboxReadAt ?? "";
  return inbox(workspace, meId).filter((notice) => notice.at > since).length;
}

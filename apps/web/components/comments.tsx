import type { Comment, User } from "@hermione/domain";
import { Markdown } from "./markdown";
import { formatTimestamp, initials } from "@/lib/format";

export function Comments({ comments, users }: { comments: Comment[]; users: User[] }) {
  const byId = new Map(users.map((user) => [user.id, user]));
  if (comments.length === 0) return <p className="muted">No comments yet.</p>;

  return (
    <ol className="comments">
      {comments.map((comment) => {
        const author = byId.get(comment.authorId);
        const name = author?.name ?? "Someone";
        return (
          <li key={comment.id}>
            <div className="comment-meta">
              <span className="avatar" aria-hidden="true">
                {initials(name)}
              </span>
              <strong>{name}</strong>
              <time dateTime={comment.createdAt}>{formatTimestamp(comment.createdAt)}</time>
            </div>
            <Markdown source={comment.body} />
          </li>
        );
      })}
    </ol>
  );
}

import type { Comment, User } from "@hermione/domain";
import { Markdown } from "./markdown";
import { formatTimestamp } from "@/lib/format";
import { Avatar } from "./avatar";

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
              <Avatar name={name} size={28} label="" />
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

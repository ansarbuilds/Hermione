import type { Metadata } from "next";
import { EmptyArt } from "@/components/illustrations";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Avatar } from "@/components/avatar";
import { Icon, type IconName } from "@/components/icons";
import { MarkInboxRead } from "@/components/inbox-tools";
import { formatTimestamp } from "@/lib/format";
import { inbox } from "@/lib/inbox";
import { currentMember, getWorkspace } from "@/lib/workspace";

export const metadata: Metadata = { title: "Inbox" };

const icons: Record<string, IconName> = { mention: "sparkles", comment: "message", assigned: "user", status: "arrow-right" };

export default async function InboxPage({ params }: { params: Promise<{ workspace: string }> }) {
  const { workspace: slug } = await params;
  const result = await getWorkspace(slug);
  if (!result) notFound();
  const { workspace } = result;
  const me = currentMember(workspace);
  const notices = me ? inbox(workspace, me.user.id) : [];
  const since = workspace.inboxReadAt ?? "";
  const unread = notices.filter((notice) => notice.at > since).length;
  const name = (id: string) => workspace.users.find((user) => user.id === id)?.name ?? "Someone";

  return (
    <section className="page">
      <header className="page-header">
        <div>
          <p className="eyebrow">
            <Icon name="message" size={13} />
            Inbox
          </p>
          <h1>{unread ? `${unread} new` : "You're all caught up"}</h1>
          <p className="lede">Mentions of you, comments on issues you watch, and work assigned to you.</p>
        </div>
        {unread ? <MarkInboxRead slug={workspace.slug} /> : null}
      </header>
      {notices.length === 0 ? (
        <div className="empty-state">
          <EmptyArt kind="inbox" />
          <strong>Nothing yet.</strong>
          <p>When someone mentions you or comments on something you watch, it shows up here.</p>
        </div>
      ) : (
        <ol className="inbox">
          {notices.map((notice, index) => (
            <li key={notice.id} data-unread={notice.at > since} style={{ "--i": Math.min(index, 12) } as React.CSSProperties}>
              <Link href={notice.href}>
                <span className="inbox-avatar">
                  <Avatar name={name(notice.actorId)} size={34} label="" />
                  <span className="inbox-kind" data-kind={notice.kind}>
                    <Icon name={icons[notice.kind] ?? "message"} size={11} strokeWidth={2.4} />
                  </span>
                </span>
                <span className="inbox-text">
                  <span>
                    <strong>{name(notice.actorId)}</strong> {notice.title} <span className="inbox-target">{notice.target}</span>
                  </span>
                  {notice.excerpt ? <span className="inbox-excerpt">{notice.excerpt}</span> : null}
                </span>
                <time dateTime={notice.at}>{formatTimestamp(notice.at)}</time>
              </Link>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

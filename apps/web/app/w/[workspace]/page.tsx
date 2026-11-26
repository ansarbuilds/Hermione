import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { fieldLabel, type Priority } from "@hermione/domain";
import { Avatar } from "@/components/avatar";
import { BreakdownBar } from "@/components/charts";
import { Icon, PriorityIcon, TypeIcon } from "@/components/icons";
import { formatDay, formatTimestamp, priorityLabel, typeLabel } from "@/lib/format";
import { inbox } from "@/lib/inbox";
import { sprintStats } from "@/lib/sprint";
import { currentMember, getWorkspace } from "@/lib/workspace";

export const metadata: Metadata = { title: "Home" };

const priorityOrder: Priority[] = ["highest", "high", "medium", "low", "lowest"];
const statusColor: Record<string, string> = { todo: "#94a3b8", in_progress: "#3b82f6", in_review: "#a855f7", done: "#10b981" };
const typeColor: Record<string, string> = { epic: "#8b5cf6", story: "#10b981", task: "#3b82f6", bug: "#ef4444", subtask: "#0ea5e9" };
const priorityColor: Record<string, string> = { highest: "#dc2626", high: "#f97316", medium: "#f59e0b", low: "#3b82f6", lowest: "#94a3b8" };

function greeting(hour: number) {
  if (hour < 5) return "Working late";
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

export default async function Home({ params }: { params: Promise<{ workspace: string }> }) {
  const { workspace: slug } = await params;
  const result = await getWorkspace(slug);
  if (!result) notFound();
  const { workspace } = result;
  const me = currentMember(workspace);
  const base = `/w/${workspace.slug}`;
  const statuses = new Map(workspace.workflow.statuses.map((status) => [status.id, status]));
  const live = workspace.issues.filter((issue) => !issue.archived);
  const open = live.filter((issue) => statuses.get(issue.statusId)?.category !== "done");
  const mine = open
    .filter((issue) => issue.assigneeId === me?.user.id)
    .sort((a, b) => priorityOrder.indexOf(a.priority) - priorityOrder.indexOf(b.priority) || (a.dueOn ?? "9").localeCompare(b.dueOn ?? "9"));
  const today = new Date().toISOString().slice(0, 10);
  const week = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
  const due = open.filter((issue) => issue.dueOn && issue.dueOn <= week).sort((a, b) => a.dueOn!.localeCompare(b.dueOn!));
  const pages = [...workspace.pages].filter((page) => page.status !== "archived").sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 5);
  const stats = sprintStats(workspace);
  const name = (id: string | null) => (id ? workspace.users.find((user) => user.id === id)?.name ?? "Someone" : null);
  const notices = me ? inbox(workspace, me.user.id).filter((notice) => notice.at > (workspace.inboxReadAt ?? "")) : [];
  const activity = live
    .flatMap((issue) => (issue.activity ?? []).map((entry) => ({ entry, issue })))
    .sort((a, b) => b.entry.at.localeCompare(a.entry.at))
    .slice(0, 8);
  const firstName = me?.user.name.split(" ")[0] ?? "there";
  const countBy = (key: (issue: (typeof live)[number]) => string) => {
    const counts = new Map<string, number>();
    for (const issue of live) counts.set(key(issue), (counts.get(key(issue)) ?? 0) + 1);
    return counts;
  };
  const byStatus = countBy((issue) => issue.statusId);
  const byType = countBy((issue) => issue.type);
  const byPriority = countBy((issue) => issue.priority);
  const byAssignee = countBy((issue) => issue.assigneeId ?? "none");

  return (
    <section className="page home">
      <header className="home-hero">
        <p className="eyebrow">
          <Icon name="sparkles" size={13} />
          {new Intl.DateTimeFormat("en", { weekday: "long", month: "long", day: "numeric" }).format(new Date())}
        </p>
        <h1>
          {greeting(new Date().getHours())}, {firstName}.
        </h1>
        <p className="lede">
          {mine.length ? `${mine.length} open ${mine.length === 1 ? "issue is" : "issues are"} yours` : "Nothing is assigned to you"}
          {due.length ? `, ${due.length} due this week` : ""}
          {notices.length ? `, and ${notices.length} new in your inbox` : ""}.
        </p>
        <div className="home-actions">
          <Link href={`${base}/issues/new`} className="button">
            <Icon name="plus" size={15} strokeWidth={2.2} /> New issue
          </Link>
          <Link href={`${base}/pages/new`} className="button button-ghost">
            <Icon name="pages" size={15} /> New page
          </Link>
          <Link href={`${base}/board`} className="button button-ghost">
            <Icon name="board" size={15} /> Board
          </Link>
        </div>
      </header>

      <div className="home-grid">
        <section className="dash-card span-2">
          <header className="dash-head">
            <h2><Icon name="user" size={15} /> Your work</h2>
            <Link href={`${base}/issues?assignee=${me?.user.id ?? ""}`} className="text-button">All of it</Link>
          </header>
          {mine.length ? (
            <ul className="work-list">
              {mine.slice(0, 7).map((issue) => {
                const status = statuses.get(issue.statusId);
                return (
                  <li key={issue.id}>
                    <Link href={`${base}/issues/${issue.key}`}>
                      <TypeIcon type={issue.type} size={16} />
                      <span className="mono">{issue.key}</span>
                      <span className="work-title">{issue.summary}</span>
                      <PriorityIcon priority={issue.priority} size={14} />
                      {issue.dueOn ? (
                        <span className="due-badge" data-due={issue.dueOn < today ? "overdue" : issue.dueOn <= week ? "soon" : undefined}>
                          {formatDay(issue.dueOn)}
                        </span>
                      ) : null}
                      <span className="status" data-status={status?.key}>
                        <span className="dot" data-status={status?.key} aria-hidden="true" />
                        {status?.name}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="muted">Nothing assigned to you. Pick something from the board.</p>
          )}
        </section>

        <section className="dash-card">
          <header className="dash-head">
            <h2><Icon name="target" size={15} /> {workspace.sprint?.name ?? "No active sprint"}</h2>
            <Link href={`${base}/sprints`} className="text-button">Sprints</Link>
          </header>
          {workspace.sprint ? (
            <div className="sprint-ring">
              <svg viewBox="0 0 36 36" width="96" height="96" aria-hidden="true">
                <circle cx="18" cy="18" r="15" className="ring-track" />
                <circle cx="18" cy="18" r="15" className="ring-value" pathLength={100} strokeDasharray={`${Math.round(stats.progress * 100)} 100`} />
              </svg>
              <div>
                <strong>{Math.round(stats.progress * 100)}%</strong>
                <span className="muted">{stats.donePoints} of {stats.points} points</span>
                <span className="muted">{stats.done} of {stats.issues} issues done</span>
                <span className="muted">{stats.daysLeft === 0 ? "Ends today" : `${stats.daysLeft} days left`}</span>
              </div>
            </div>
          ) : (
            <p className="muted">Plan a sprint and start it to track progress here.</p>
          )}
        </section>

        <section className="dash-card">
          <header className="dash-head">
            <h2><Icon name="calendar" size={15} /> Due this week</h2>
          </header>
          {due.length ? (
            <ul className="mini-list">
              {due.slice(0, 6).map((issue) => (
                <li key={issue.id}>
                  <Link href={`${base}/issues/${issue.key}`}>
                    <span className="due-badge" data-due={issue.dueOn! < today ? "overdue" : "soon"}>{formatDay(issue.dueOn!)}</span>
                    <span className="work-title">{issue.summary}</span>
                    <Avatar name={name(issue.assigneeId)} size={20} label="" />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">Nothing due in the next seven days.</p>
          )}
        </section>

        <section className="dash-card">
          <header className="dash-head">
            <h2><Icon name="pages" size={15} /> Recently edited pages</h2>
          </header>
          <ul className="mini-list">
            {pages.map((page) => (
              <li key={page.id}>
                <Link href={`${base}/pages/${page.slug}`}>
                  <span className="mini-icon">{page.icon ?? <Icon name="file" size={14} />}</span>
                  <span className="work-title">{page.title}</span>
                  <span className="muted">{formatTimestamp(page.updatedAt)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <section className="dash-card">
          <header className="dash-head">
            <h2><Icon name="history" size={15} /> Recent activity</h2>
          </header>
          {activity.length ? (
            <ul className="mini-list">
              {activity.map(({ entry, issue }) => (
                <li key={entry.id}>
                  <Link href={`${base}/issues/${issue.key}`}>
                    <Avatar name={name(entry.actorId)} size={20} label="" />
                    <span className="work-title">
                      <strong>{name(entry.actorId)?.split(" ")[0]}</strong>{" "}
                      {entry.field === "created" || entry.field === "comment" ? fieldLabel[entry.field] : `changed ${fieldLabel[entry.field] ?? entry.field}`}{" "}
                      <span className="mono">{issue.key}</span>
                    </span>
                    <span className="muted">{formatTimestamp(entry.at)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">Changes you make to issues show up here.</p>
          )}
        </section>
      </div>

      <h2 className="home-section-title">Project overview</h2>
      <div className="overview-grid">
        <section className="dash-card">
          <header className="dash-head"><h2>By status</h2></header>
          <BreakdownBar
            label="Issues by status"
            parts={[...workspace.workflow.statuses].sort((a, b) => a.position - b.position).map((status) => ({ name: status.name, value: byStatus.get(status.id) ?? 0, color: statusColor[status.key] ?? "#94a3b8" }))}
          />
        </section>
        <section className="dash-card">
          <header className="dash-head"><h2>By type</h2></header>
          <BreakdownBar label="Issues by type" parts={(["epic", "story", "task", "bug", "subtask"] as const).map((type) => ({ name: typeLabel[type], value: byType.get(type) ?? 0, color: typeColor[type]! }))} />
        </section>
        <section className="dash-card">
          <header className="dash-head"><h2>By priority</h2></header>
          <BreakdownBar label="Issues by priority" parts={priorityOrder.map((priority) => ({ name: priorityLabel[priority], value: byPriority.get(priority) ?? 0, color: priorityColor[priority]! }))} />
        </section>
        <section className="dash-card">
          <header className="dash-head"><h2>By assignee</h2></header>
          <ul className="assignee-load">
            {[...workspace.users.map((user) => ({ id: user.id, name: user.name })), { id: "none", name: "Unassigned" }]
              .map((person) => ({ ...person, count: byAssignee.get(person.id) ?? 0 }))
              .filter((person) => person.count > 0)
              .sort((a, b) => b.count - a.count)
              .map((person) => (
                <li key={person.id}>
                  <Avatar name={person.id === "none" ? null : person.name} size={22} label="" />
                  <span>{person.name}</span>
                  <span className="load-bar" aria-hidden="true">
                    <span style={{ width: `${(person.count / Math.max(1, live.length)) * 100}%` }} />
                  </span>
                  <strong>{person.count}</strong>
                </li>
              ))}
          </ul>
        </section>
      </div>
    </section>
  );
}

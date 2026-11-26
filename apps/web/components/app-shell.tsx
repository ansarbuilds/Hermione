import Link from "next/link";
import { ViewTransition } from "react";
import { backlogIssues, boardColumns, type Workspace } from "@hermione/domain";
import { currentMember } from "@/lib/workspace";
import { sprintStats } from "@/lib/sprint";
import { AppearanceControl } from "./appearance";
import { Avatar } from "./avatar";
import { CommandPalette, PaletteTrigger, type PaletteItem } from "./command-palette";
import { Icon } from "./icons";
import { Toaster } from "./toaster";
import { Shortcuts } from "./shortcuts";
import { SidebarToggle } from "./sidebar-toggle";
import { unreadCount } from "@/lib/inbox";
import { listWorkspaces, readRevision } from "@/lib/local-store";
import { RevisionWatcher } from "./revision-watcher";
import { WorkspaceSwitcher } from "./workspace-switcher";
import { WorkspaceNav } from "./workspace-nav";

export async function AppShell({
  workspace,
  children,
}: {
  workspace: Workspace;
  children: React.ReactNode;
}) {
  const boardCount = boardColumns(workspace).reduce((sum, column) => sum + column.issues.length, 0);
  const actor = currentMember(workspace);
  const others = workspace.users.filter((user) => user.id !== actor?.user.id);
  const base = `/w/${workspace.slug}`;
  const stats = sprintStats(workspace);
  const percent = Math.round(stats.progress * 100);

  const paletteItems: PaletteItem[] = [
    { kind: "nav", id: "nav-home", label: "Home", href: base, icon: "sparkles" },
    { kind: "nav", id: "nav-inbox", label: "Inbox", href: `${base}/inbox`, icon: "message" },
    { kind: "nav", id: "nav-board", label: "Board", href: `${base}/board`, icon: "board" },
    { kind: "nav", id: "nav-backlog", label: "Backlog", href: `${base}/backlog`, icon: "backlog" },
    { kind: "nav", id: "nav-issues", label: "Issues", href: `${base}/issues`, icon: "issues" },
    { kind: "nav", id: "nav-sprints", label: "Sprints", href: `${base}/sprints`, icon: "target" },
    { kind: "nav", id: "nav-roadmap", label: "Roadmap", href: `${base}/roadmap`, icon: "calendar" },
    { kind: "nav", id: "nav-releases", label: "Releases", href: `${base}/releases`, icon: "flag" },
    { kind: "nav", id: "nav-pages", label: "Pages", href: `${base}/pages`, icon: "pages" },
    { kind: "nav", id: "nav-settings", label: "Settings", href: `${base}/settings`, icon: "palette" },
    { kind: "nav", id: "nav-new", label: "New project", href: "/new", icon: "plus" },
    ...workspace.issues
      .slice()
      .sort((a, b) => a.number - b.number)
      .map(
        (issue): PaletteItem => ({
          kind: "issue",
          id: `issue-${issue.id}`,
          label: issue.summary,
          key: issue.key,
          type: issue.type,
          href: `${base}/issues/${issue.key}`,
          text: [issue.description, ...issue.comments.map((comment) => comment.body), issue.labels.join(" ")].join("\n").slice(0, 4000),
        }),
      ),
    ...workspace.pages.map(
      (page): PaletteItem => ({
        kind: "page",
        id: `page-${page.id}`,
        label: page.title,
        href: `${base}/pages/${page.slug}`,
        icon: page.icon ?? null,
        text: [page.body, ...page.comments.map((comment) => comment.body)].join("\n").slice(0, 6000),
      }),
    ),
  ];

  return (
    <div className="shell">
      <a className="skip" href="#content">
        Skip to content
      </a>
      <div className="app-backdrop" aria-hidden="true">
        <span className="orb orb-a" />
        <span className="orb orb-b" />
        <span className="orb orb-c" />
      </div>
      <aside className="sidebar">
        <div className="side-top">
          <Link className="side-brand" href="/">
            <span className="mark" aria-hidden="true">
              <LogoGlyph />
            </span>
            <span className="side-label">Hermione</span>
          </Link>
          <SidebarToggle />
        </div>

        <WorkspaceSwitcher
          current={{ slug: workspace.slug, name: workspace.project.name, key: workspace.project.key }}
          workspaces={await listWorkspaces()}
        />

        <PaletteTrigger />

        <WorkspaceNav
          slug={workspace.slug}
          unread={actor ? unreadCount(workspace, actor.user.id) : 0}
          counts={{
            board: boardCount,
            backlog: backlogIssues(workspace).length,
            issues: workspace.issues.filter((issue) => !issue.archived).length,
            sprints: (workspace.sprints ?? []).filter((sprint) => sprint.state !== "closed").length,
            roadmap: workspace.issues.filter((issue) => issue.type === "epic" && !issue.archived).length,
            releases: (workspace.releases ?? []).filter((release) => !release.released).length,
            pages: workspace.pages.length,
          }}
        />

        {workspace.sprint ? (
          <Link className="sprint-widget" href={`${base}/board`}>
            <span className="sprint-widget-head">
              <span className="sprint-widget-title">
                <Icon name="target" size={14} />
                {workspace.sprint.name}
              </span>
              <span className="sprint-widget-pct">{percent}%</span>
            </span>
            <span className="progress" aria-hidden="true">
              <span style={{ width: `${percent}%` }} />
            </span>
            <span className="sprint-widget-meta">
              <span>
                {stats.donePoints} of {stats.points} pts done
              </span>
              {stats.daysLeft !== null ? (
                <span>{stats.daysLeft === 0 ? "Ends today" : `${stats.daysLeft}d left`}</span>
              ) : null}
            </span>
            <span className="sr-only">
              Sprint progress: {percent} percent of points done.
            </span>
          </Link>
        ) : null}

        <div className="side-presence">
          {actor ? (
            <div className="you">
              <Avatar name={actor.user.name} size={30} label="" />
              <span>
                <strong>{actor.user.name}</strong>
                <span>You · {actor.membership.orgRole === "owner" ? "Owner" : "Member"}</span>
              </span>
            </div>
          ) : null}
          <div className="side-meta">
            {others.length > 0 ? (
              <ul className="avatar-row" aria-label="Also in this workspace">
                {others.map((user) => (
                  <li key={user.id}>
                    <Avatar name={user.name} size={24} />
                  </li>
                ))}
              </ul>
            ) : null}
            <p className="side-foot">
              <span className="saved-dot" aria-hidden="true" />
              Saved locally
            </p>
          </div>
          <AppearanceControl />
        </div>
      </aside>
      <div className="workspace-main">
        <div id="content" tabIndex={-1}>
          <ViewTransition>{children}</ViewTransition>
        </div>
      </div>
      <CommandPalette
        items={paletteItems}
        slug={workspace.slug}
        statuses={[...workspace.workflow.statuses].sort((a, b) => a.position - b.position).map((status) => ({ id: status.id, name: status.name, key: status.key }))}
      />
      <Shortcuts slug={workspace.slug} />
      <Toaster />
      <RevisionWatcher revision={await readRevision()} />
    </div>
  );
}

export function LogoGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" aria-hidden="true">
      <path d="M6 4v16M18 4v16" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
      <path d="M6 12c3.2-2.6 8.8-2.6 12 0" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
    </svg>
  );
}

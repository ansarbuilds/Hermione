import Link from "next/link";
import { SyncStatusLine } from "@/components/sync";
import { ViewTransition } from "react";
import { boardColumns, type Workspace } from "@hermione/domain";
import { currentMember, daysLeft, localDay, overloaded, quarterOf, triageQueue, workload } from "@hermione/core";
import { RecurringRunner } from "@/components/recurring-runner";
import { sprintStats } from "@/lib/sprint";
import { AppearanceControl } from "@/components/appearance";
import { Avatar } from "@/components/avatar";
import { CommandPalette, PaletteTrigger, type PaletteItem } from "@/components/command-palette";
import { ContextMenu } from "@/components/context-menu";
import { DepthField } from "@/components/depth";
import { DigestRunner } from "@/components/digest";
import { digestText } from "@/lib/digest";
import { TimerChip } from "@/components/timer";
import { UndoHistory } from "@/components/undo-history";
import { Icon } from "@/components/icons";
import { LogoGlyph } from "@/components/logo";
import { Toaster } from "@/components/toaster";
import { Shortcuts } from "@/components/shortcuts";
import { SidebarToggle } from "@/components/sidebar-toggle";
import { unreadCount } from "@/lib/inbox";
import { Assistant } from "@/components/assistant";
import { RevisionWatcher } from "@/components/revision-watcher";
import { Tour } from "@/components/tour";
import { WhatsNew } from "@/components/whats-new";
import { WorkspaceSwitcher } from "@/components/workspace-switcher";
import { WorkspaceNav } from "@/components/workspace-nav";
import { MobileNav } from "@/components/mobile-nav";

export type ShellData = {
  workspace: Workspace;
  workspaces: { slug: string; name: string; key: string; icon?: string | null; color?: string | null; archived?: boolean }[];
  /** The saved file's revision, so the window notices changes made elsewhere. */
  revision: number;
  role: string;
  version: string | null;
};

/** The sidebar, palette and assistant around every workspace page. Shared by the Next.js and Vite apps. */
export function AppShellView({ workspace, workspaces, revision, role, version, children }: ShellData & { children: React.ReactNode }) {
  const boardCount = boardColumns(workspace).reduce((sum, column) => sum + column.issues.length, 0);
  const actor = currentMember(workspace);
  const others = workspace.users.filter((user) => user.id !== actor?.user.id);
  const base = `/w/${workspace.slug}`;
  const stats = sprintStats(workspace);
  const percent = Math.round(stats.progress * 100);

  const paletteItems: PaletteItem[] = [
    { kind: "nav", id: "nav-home", label: "Home", href: base, icon: "sparkles" },
    { kind: "nav", id: "nav-inbox", label: "Inbox", href: `${base}/inbox`, icon: "message" },
    { kind: "nav", id: "nav-triage", label: "Triage", href: `${base}/triage`, icon: "layers" },
    { kind: "nav", id: "nav-epics", label: "Epics", href: `${base}/epics`, icon: "epic" },
    { kind: "nav", id: "nav-board", label: "Board", href: `${base}/board`, icon: "board" },
    { kind: "nav", id: "nav-issues", label: "Issues", href: `${base}/issues`, icon: "issues" },
    { kind: "nav", id: "nav-sprints", label: "Sprints", href: `${base}/sprints`, icon: "target" },
    { kind: "nav", id: "nav-roadmap", label: "Roadmap", href: `${base}/roadmap`, icon: "timeline" },
    { kind: "nav", id: "nav-goals", label: "Goals", href: `${base}/goals`, icon: "goal" },
    { kind: "nav", id: "nav-portfolio", label: "All projects", href: `${base}/portfolio`, icon: "layers" },
    { kind: "nav", id: "nav-my-day", label: "My day", href: `${base}/my-day`, icon: "sun" },
    { kind: "nav", id: "nav-workload", label: "Workload", href: `${base}/workload`, icon: "users" },
    { kind: "nav", id: "nav-calendar", label: "Calendar", href: `${base}/calendar`, icon: "calendar" },
    { kind: "nav", id: "nav-reports", label: "Reports", href: `${base}/reports`, icon: "layers" },
    { kind: "nav", id: "nav-releases", label: "Releases", href: `${base}/releases`, icon: "flag" },
    { kind: "nav", id: "nav-pages", label: "Pages", href: `${base}/pages`, icon: "pages" },
    { kind: "nav", id: "nav-settings", label: "Settings", href: `${base}/settings`, icon: "gear" },
    { kind: "nav", id: "nav-new", label: "New project", href: "/new", icon: "plus" },
  ];

  return (
    <div className="shell">
      <RecurringRunner slug={workspace.slug} due={(workspace.recurring ?? []).some((rule) => !rule.paused && rule.next <= localDay())} staleTrash={(workspace.trash ?? []).some((item) => daysLeft(item) === 0)} />
      <a className="skip" href="#content">
        Skip to content
      </a>
      <div className="app-backdrop" aria-hidden="true">
      </div>
      <MobileNav slug={workspace.slug} projectName={workspace.project.name} unread={actor ? unreadCount(workspace, actor.user.id) : 0} />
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
          current={{ slug: workspace.slug, name: workspace.project.name, key: workspace.project.key, icon: workspace.project.icon, color: workspace.project.color, archived: workspace.project.archived }}
          workspaces={workspaces}
        />

        <PaletteTrigger />
        <TimerChip />

        <WorkspaceNav
          slug={workspace.slug}
          unread={actor ? unreadCount(workspace, actor.user.id) : 0}
          triage={workspace.project.triage || workspace.issues.some((issue) => issue.triage && !issue.archived) ? triageQueue(workspace).length : null}
          counts={{
            epics: workspace.issues.filter((issue) => issue.type === "epic" && !issue.archived && workspace.workflow.statuses.find((status) => status.id === issue.statusId)?.category !== "done").length,
            board: boardCount,
            issues: workspace.issues.filter((issue) => !issue.archived).length,
            sprints: (workspace.sprints ?? []).filter((sprint) => sprint.state !== "closed").length,
            roadmap: workspace.issues.filter((issue) => issue.type === "epic" && !issue.archived).length,
            workload: (() => {
              const load = workload(workspace);
              return load.rows.filter((row) => row.userId && load.sprints.some((sprint) => overloaded(row.cells[sprint.id], row.usual))).length;
            })(),
            goals: (workspace.goals ?? []).filter((goal) => goal.quarter === quarterOf(localDay())).length,
            // Finished in the last 7 days; cheap enough for every page.
            reports: workspace.issues.filter((issue) => !issue.archived && issue.updatedAt >= new Date(Date.now() - 7 * 86_400_000).toISOString() && workspace.workflow.statuses.find((status) => status.id === issue.statusId)?.category === "done").length,
            calendar: workspace.issues.filter((issue) => issue.dueOn && !issue.archived && issue.dueOn.slice(0, 7) === localDay().slice(0, 7)).length,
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
                <span>{actor.membership.orgRole === "owner" ? "You, owner" : "You"}</span>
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
            <SyncStatusLine />
          </div>
          <AppearanceControl />
        </div>
      </aside>
      <div className="workspace-main">
        <div id="content" tabIndex={-1}>
          <ViewTransition>{children}</ViewTransition>
        </div>
      </div>
      <UndoHistory slug={workspace.slug} revision={revision} />
      <CommandPalette
        items={paletteItems}
        revision={revision}
        slug={workspace.slug}
        statuses={[...workspace.workflow.statuses].sort((a, b) => a.position - b.position).map((status) => ({ id: status.id, name: status.name, key: status.key }))}
      />
      <ContextMenu
        slug={workspace.slug}
        meId={actor?.user.id ?? null}
        statuses={[...workspace.workflow.statuses].sort((a, b) => a.position - b.position).map((status) => ({ id: status.id, name: status.name }))}
      />
      <DigestRunner title={digestText(workspace)?.title ?? null} body={digestText(workspace)?.body ?? null} />
      <Shortcuts slug={workspace.slug} />
      <Toaster />
      <DepthField />
      <Tour />
      <WhatsNew version={version} />
      <Assistant slug={workspace.slug} firstName={actor?.user.name.split(" ")[0] ?? "there"} role={role} />
      <RevisionWatcher revision={revision} />
    </div>
  );
}


import Link from "next/link";
import { backlogIssues, boardColumns, type Workspace } from "@hermione/domain";
import type { WorkspaceSource } from "@/lib/workspace";
import { initials } from "@/lib/format";
import { WorkspaceNav } from "./workspace-nav";

export function AppShell({
  workspace,
  source,
  children,
}: {
  workspace: Workspace;
  source: WorkspaceSource;
  children: React.ReactNode;
}) {
  const boardCount = boardColumns(workspace).reduce((sum, column) => sum + column.issues.length, 0);
  const membership = new Map(workspace.memberships.map((item) => [item.userId, item.projectRole]));

  return (
    <div className="shell">
      <a className="skip" href="#content">
        Skip to content
      </a>
      <aside className="sidebar">
        <Link className="side-brand" href="/">
          <span className="mark" aria-hidden="true">
            H
          </span>
          Hermione
        </Link>
        <p className="side-project">
          <span className="mono">{workspace.project.key}</span>
          <span>{workspace.project.name}</span>
        </p>
        {workspace.sprint ? <p className="side-sprint">{workspace.sprint.name}</p> : null}
        <WorkspaceNav
          slug={workspace.slug}
          counts={{
            board: boardCount,
            backlog: backlogIssues(workspace).length,
            issues: workspace.issues.length,
            pages: workspace.pages.length,
          }}
        />
        <ul className="people">
          {workspace.users.map((user) => (
            <li key={user.id} title={`${user.name} · ${membership.get(user.id) ?? "member"}`}>
              <span className="avatar">{initials(user.name)}</span>
              <span>{user.name}</span>
            </li>
          ))}
        </ul>
        <p className="side-foot">{source === "database" ? "Postgres" : "Sample data"}</p>
      </aside>
      <div className="workspace-main">
        <p className="banner" role="status">
          {source === "database"
            ? "Reading the seeded workspace from Postgres. Card moves stay in this tab until transitions are saved."
            : "Sample data, held in memory. Card moves stay in this tab. Connect Postgres when you want this workspace stored."}
        </p>
        <div id="content">{children}</div>
      </div>
    </div>
  );
}

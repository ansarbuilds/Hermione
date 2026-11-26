import Link from "next/link";
import { backlogIssues, boardColumns, type Workspace } from "@hermione/domain";
import { initials } from "@/lib/format";
import { currentMember } from "@/lib/workspace";
import { AppearanceControl } from "./appearance";
import { WorkspaceNav } from "./workspace-nav";

export function AppShell({
  workspace,
  children,
}: {
  workspace: Workspace;
  children: React.ReactNode;
}) {
  const boardCount = boardColumns(workspace).reduce((sum, column) => sum + column.issues.length, 0);
  const actor = currentMember(workspace);
  const others = workspace.users.filter((user) => user.id !== actor?.user.id);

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
        <WorkspaceNav
          slug={workspace.slug}
          counts={{
            board: boardCount,
            backlog: backlogIssues(workspace).length,
            issues: workspace.issues.length,
            pages: workspace.pages.length,
          }}
        />
        <div className="side-presence">
          {actor ? (
            <div className="you">
              <span className="avatar" aria-hidden="true">
                {initials(actor.user.name)}
              </span>
              <span>
                <strong>{actor.user.name}</strong>
                <span>You</span>
              </span>
            </div>
          ) : null}
          <div className="side-meta">
            {others.length > 0 ? (
              <ul className="avatar-row" aria-label="Also in this workspace">
                {others.map((user) => (
                  <li key={user.id}>
                    <span className="avatar">
                      <span className="sr-only">{user.name}</span>
                      <span aria-hidden="true">{initials(user.name)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
            <p className="side-foot">Saved on this machine</p>
          </div>
          <AppearanceControl />
        </div>
      </aside>
      <div className="workspace-main">
        <div id="content" tabIndex={-1}>
          {children}
        </div>
      </div>
    </div>
  );
}

import { backlogIssues, can, labelColor } from "@hermione/domain";
import { Icon } from "@/components/icons";
import { IssueBrowser } from "@/components/issue-browser";
import { issueFormOptions } from "@/lib/issue-form-options";
import { issueRows } from "@/lib/issue-rows";
import { localDay, currentMember } from "@hermione/core";
import type { Workspace } from "@hermione/domain";

/** Shared by the Next.js page and the Vite app. */
export function BacklogView({ workspace }: { workspace: Workspace }) {
  const me = currentMember(workspace);
  const options = issueFormOptions(workspace);
  const open = new Set((workspace.sprints ?? []).filter((sprint) => sprint.state !== "closed").map((sprint) => sprint.id));
  const issues = [
    ...backlogIssues(workspace),
    ...workspace.issues.filter((issue) => issue.archived && (!issue.sprintId || !open.has(issue.sprintId))),
  ];

  return (
    <section className="page">
      <header className="page-header">
        <div>
          <p className="eyebrow">
            <Icon name="backlog" size={13} />
            Backlog
          </p>
          <h1>Not in a sprint</h1>
          <p className="lede">Ranked and waiting. Drag rows by the handle to change the order, or select some and move them into a sprint.</p>
        </div>
      </header>
      <IssueBrowser
        slug={workspace.slug}
        rows={issueRows(workspace, issues)}
        statuses={options.statuses}
        users={options.users}
        sprints={options.sprints}
        views={(workspace.savedViews ?? []).filter((view) => view.page === "backlog")}
        viewPage="backlog"
        label="Backlog"
        defaultSort="rank"
        rankable
        labelColors={Object.fromEntries([...new Set(workspace.issues.flatMap((issue) => issue.labels))].map((name) => [name.toLowerCase(), labelColor(name, workspace)]))}
        editable={Boolean(me && can(me.membership, "issue.edit"))}
        filterContext={{
          meId: me?.user.id ?? null,
          today: localDay(),
          currentSprint: workspace.sprint?.name ?? null,
          handles: Object.fromEntries(workspace.users.map((user) => [user.id, user.handle])),
        }}
      />
    </section>
  );
}

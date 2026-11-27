import Link from "next/link";
import { can, labelColor } from "@hermione/domain";
import { Icon } from "@/components/icons";
import { IssueBrowser } from "@/components/issue-browser";
import { issueFormOptions } from "@/lib/issue-form-options";
import { issueRows } from "@/lib/issue-rows";
import { localDay, currentMember } from "@hermione/core";
import type { Workspace } from "@hermione/domain";

/** Shared by the Next.js page and the Vite app. */
export function IssuesView({ workspace }: { workspace: Workspace }) {
  const base = `/w/${workspace.slug}`;
  const me = currentMember(workspace);
  const editable = Boolean(me && can(me.membership, "issue.edit"));
  const options = issueFormOptions(workspace);

  return (
    <section className="page">
      <header className="page-header">
        <div>
          <p className="eyebrow">
            <Icon name="issues" size={13} />
            {workspace.project.name}
          </p>
          <h1>Issues</h1>
          <p className="lede">Every issue in the project. Sort by any column, filter, save a view, or select rows to change them together.</p>
        </div>
        {me && can(me.membership, "issue.create") ? (
          <Link href={`${base}/issues/new`} className="button">
            <Icon name="plus" size={15} strokeWidth={2.2} />
            New issue
          </Link>
        ) : null}
      </header>
      <IssueBrowser
        slug={workspace.slug}
        rows={issueRows(workspace, workspace.issues)}
        statuses={options.statuses}
        users={options.users}
        sprints={options.sprints}
        views={(workspace.savedViews ?? []).filter((view) => !view.page || view.page === "issues")}
        label="Issues"
        defaultSort="key"
        labelColors={Object.fromEntries([...new Set(workspace.issues.flatMap((issue) => issue.labels))].map((name) => [name.toLowerCase(), labelColor(name, workspace)]))}
        editable={editable}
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

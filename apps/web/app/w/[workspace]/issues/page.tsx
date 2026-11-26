import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { can, labelColor } from "@hermione/domain";
import { Icon } from "@/components/icons";
import { IssueBrowser } from "@/components/issue-browser";
import { issueFormOptions } from "@/lib/issue-form-options";
import { issueRows } from "@/lib/issue-rows";
import { currentMember, getWorkspace } from "@/lib/workspace";

export const metadata: Metadata = { title: "Issues" };

export default async function IssuesPage({ params }: { params: Promise<{ workspace: string }> }) {
  const { workspace: slug } = await params;
  const result = await getWorkspace(slug);
  if (!result) notFound();
  const { workspace } = result;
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
        views={workspace.savedViews ?? []}
        label="Issues"
        defaultSort="key"
        labelColors={Object.fromEntries([...new Set(workspace.issues.flatMap((issue) => issue.labels))].map((name) => [name.toLowerCase(), labelColor(name, workspace)]))}
        editable={editable}
      />
    </section>
  );
}

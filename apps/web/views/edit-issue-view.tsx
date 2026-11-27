import Link from "next/link";
import { notFound } from "next/navigation";
import { IssueForm } from "@/components/issue-form";
import { issueFormOptions } from "@/lib/issue-form-options";
import { updateIssue } from "@/app/w/[workspace]/issues/actions";
import type { Workspace } from "@hermione/domain";

/** Shared by the Next.js page and the Vite app. */
export function EditIssueView({ workspace, issueKey: key }: { workspace: Workspace; issueKey: string }) {
  const issue = workspace.issues.find((item) => item.key === key);
  if (!issue) notFound();
  const base = `/w/${workspace.slug}`;
  const issueHref = `${base}/issues/${issue.key}`;

  return (
    <section className="page">
      <header className="page-header">
        <div>
          <p className="crumbs">
            <Link href={`${base}/issues`}>Issues</Link>
            <span aria-hidden="true"> / </span>
            <Link className="mono" href={issueHref}>
              {issue.key}
            </Link>
          </p>
          <h1>Edit issue</h1>
        </div>
      </header>
      <IssueForm
        action={updateIssue.bind(null, workspace.slug, issue.id)}
        issue={issue}
        {...issueFormOptions(workspace, issue.id)}
        cancelHref={issueHref}
        submitLabel="Save changes"
        slug={workspace.slug}
      />
    </section>
  );
}

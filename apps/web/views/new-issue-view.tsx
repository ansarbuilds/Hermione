import Link from "next/link";
import { IssueForm } from "@/components/issue-form";
import { issueFormOptions } from "@/lib/issue-form-options";
import { createIssue } from "@/app/w/[workspace]/issues/actions";
import type { Workspace } from "@hermione/domain";

/** Shared by the Next.js page and the Vite app. */
export function NewIssueView({ workspace }: { workspace: Workspace }) {
  const base = `/w/${workspace.slug}`;

  return (
    <section className="page">
      <header className="page-header">
        <div>
          <p className="crumbs">
            <Link href={`${base}/issues`}>Issues</Link>
          </p>
          <h1>New issue</h1>
        </div>
      </header>
      <IssueForm
        action={createIssue.bind(null, workspace.slug)}
        {...issueFormOptions(workspace)}
        cancelHref={`${base}/issues`}
        submitLabel="Create issue"
      />
    </section>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { IssueForm } from "@/components/issue-form";
import { issueFormOptions } from "@/lib/issue-form-options";
import { getWorkspace } from "@/lib/workspace";
import { updateIssue } from "../../actions";

type Params = { workspace: string; key: string };

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { key } = await params;
  return { title: `Edit ${key}` };
}

export default async function EditIssuePage({ params }: { params: Promise<Params> }) {
  const { workspace: slug, key } = await params;
  const result = await getWorkspace(slug);
  if (!result) notFound();
  const { workspace } = result;
  const issue = workspace.issues.find((item) => item.key === key);
  if (!issue) notFound();
  const base = `/w/${workspace.slug}`;
  const issueHref = `${base}/issues/${issue.key}`;

  return (
    <section className="page">
      <header className="page-header">
        <div>
          <p className="eyebrow">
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
      />
    </section>
  );
}

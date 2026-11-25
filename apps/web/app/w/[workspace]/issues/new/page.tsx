import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { IssueForm } from "@/components/issue-form";
import { issueFormOptions } from "@/lib/issue-form-options";
import { getWorkspace } from "@/lib/workspace";
import { createIssue } from "../actions";

export const metadata: Metadata = { title: "New issue" };

export default async function NewIssuePage({ params }: { params: Promise<{ workspace: string }> }) {
  const { workspace: slug } = await params;
  const result = await getWorkspace(slug);
  if (!result) notFound();
  const { workspace } = result;
  const base = `/w/${workspace.slug}`;

  return (
    <section className="page">
      <header className="page-header">
        <div>
          <p className="eyebrow">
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

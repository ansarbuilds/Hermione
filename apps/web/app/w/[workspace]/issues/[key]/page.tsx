import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getWorkspace } from "@/lib/workspace";
import { IssueView } from "@/views/issue-view";

type Params = { workspace: string; key: string };

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { workspace: slug, key } = await params;
  const result = await getWorkspace(slug);
  const issue = result?.workspace.issues.find((item) => item.key === key);
  return { title: issue ? `${issue.key} ${issue.summary}` : key };
}

export default async function IssuePage({ params }: { params: Promise<Params> }) {
  const { workspace: slug, key } = await params;
  const result = await getWorkspace(slug);
  if (!result) notFound();
  const { workspace } = result;
  return <IssueView workspace={workspace} issueKey={key} />;
}

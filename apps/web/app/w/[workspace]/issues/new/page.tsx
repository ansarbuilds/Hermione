import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getWorkspace } from "@/lib/workspace";
import { NewIssueView } from "@/views/new-issue-view";

export const metadata: Metadata = { title: "New issue" };

export default async function NewIssuePage({ params }: { params: Promise<{ workspace: string }> }) {
  const { workspace: slug } = await params;
  const result = await getWorkspace(slug);
  if (!result) notFound();
  const { workspace } = result;
  return <NewIssueView workspace={workspace} />;
}

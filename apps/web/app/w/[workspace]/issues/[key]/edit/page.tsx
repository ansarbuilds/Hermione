import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getWorkspace } from "@/lib/workspace";
import { EditIssueView } from "@/views/edit-issue-view";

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
  return <EditIssueView workspace={workspace} issueKey={key} />;
}

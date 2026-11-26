import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getWorkspace } from "@/lib/workspace";
import { IssuesView } from "@/views/issues-view";

export const metadata: Metadata = { title: "Issues" };

export default async function IssuesPage({ params }: { params: Promise<{ workspace: string }> }) {
  const { workspace: slug } = await params;
  const result = await getWorkspace(slug);
  if (!result) notFound();
  const { workspace } = result;
  return <IssuesView workspace={workspace} />;
}

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getWorkspace } from "@/lib/workspace";
import { BacklogView } from "@/views/backlog-view";

export const metadata: Metadata = { title: "Backlog" };

export default async function BacklogPage({ params }: { params: Promise<{ workspace: string }> }) {
  const { workspace: slug } = await params;
  const result = await getWorkspace(slug);
  if (!result) notFound();
  const { workspace } = result;
  return <BacklogView workspace={workspace} />;
}

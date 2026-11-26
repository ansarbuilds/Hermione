import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getWorkspace } from "@/lib/workspace";
import { SprintsView } from "@/views/sprints-view";

export const metadata: Metadata = { title: "Sprints" };

export default async function SprintsPage({ params }: { params: Promise<{ workspace: string }> }) {
  const { workspace: slug } = await params;
  const result = await getWorkspace(slug);
  if (!result) notFound();
  const { workspace } = result;
  return <SprintsView workspace={workspace} />;
}

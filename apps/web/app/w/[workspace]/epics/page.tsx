import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getWorkspace } from "@/lib/workspace";
import { EpicsView } from "@/views/epics-view";

export const metadata: Metadata = { title: "Epics" };

export default async function EpicsPage({ params }: { params: Promise<{ workspace: string }> }) {
  const { workspace: slug } = await params;
  const result = await getWorkspace(slug);
  if (!result) notFound();
  return <EpicsView workspace={result.workspace} />;
}

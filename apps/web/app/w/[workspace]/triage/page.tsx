import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getWorkspace } from "@/lib/workspace";
import { TriageView } from "@/views/triage-view";

export const metadata: Metadata = { title: "Triage" };

export default async function TriagePage({ params }: { params: Promise<{ workspace: string }> }) {
  const { workspace: slug } = await params;
  const result = await getWorkspace(slug);
  if (!result) notFound();
  return <TriageView workspace={result.workspace} />;
}

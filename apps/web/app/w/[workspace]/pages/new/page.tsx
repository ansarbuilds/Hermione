import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getWorkspace } from "@/lib/workspace";
import { NewPageView } from "@/views/new-page-view";

export const metadata: Metadata = { title: "New page" };

export default async function NewPage({
  params,
  searchParams,
}: {
  params: Promise<{ workspace: string }>;
  searchParams: Promise<{ parent?: string; template?: string }>;
}) {
  const { workspace: slug } = await params;
  const { parent, template: templateId } = await searchParams;
  const result = await getWorkspace(slug);
  if (!result) notFound();
  const { workspace } = result;
  return <NewPageView workspace={workspace} parent={parent} templateId={templateId} />;
}

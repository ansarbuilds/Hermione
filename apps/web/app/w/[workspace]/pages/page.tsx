import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getWorkspace } from "@/lib/workspace";
import { PagesView } from "@/views/pages-view";

export const metadata: Metadata = { title: "Pages" };

export default async function PagesIndex({
  params,
  searchParams,
}: {
  params: Promise<{ workspace: string }>;
  searchParams: Promise<{ label?: string }>;
}) {
  const { workspace: slug } = await params;
  const result = await getWorkspace(slug);
  if (!result) notFound();
  const { workspace } = result;
  const { label } = await searchParams;
  return <PagesView workspace={workspace} canSave={result.source === "local"} label={typeof label === "string" ? label : undefined} />;
}

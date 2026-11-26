import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getWorkspace } from "@/lib/workspace";
import { EditPageView } from "@/views/edit-page-view";

type Params = { workspace: string; slug: string };

export const metadata: Metadata = { title: "Edit page" };

export default async function EditPage({ params }: { params: Promise<Params> }) {
  const { workspace: slug, slug: pageSlug } = await params;
  const result = await getWorkspace(slug);
  if (!result) notFound();
  const { workspace } = result;
  return <EditPageView workspace={workspace} pageSlug={pageSlug} />;
}

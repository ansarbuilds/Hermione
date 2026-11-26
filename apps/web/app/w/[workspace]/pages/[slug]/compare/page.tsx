import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getWorkspace } from "@/lib/workspace";
import { readPageVersions } from "@/lib/local-store";
import { ComparePagesView } from "@/views/compare-pages-view";

type Params = { workspace: string; slug: string };

export const metadata: Metadata = { title: "Compare versions" };

export default async function ComparePage({ params, searchParams }: { params: Promise<Params>; searchParams: Promise<{ from?: string; to?: string }> }) {
  const { workspace: slug, slug: pageSlug } = await params;
  const query = await searchParams;
  const result = await getWorkspace(slug);
  if (!result) notFound();
  const { workspace } = result;
  const page = workspace.pages.find((item) => item.slug === pageSlug);
  if (!page) notFound();
  const versions = await readPageVersions(workspace.slug, page.id);
  return <ComparePagesView workspace={workspace} pageSlug={pageSlug} query={query} versions={versions} />;
}

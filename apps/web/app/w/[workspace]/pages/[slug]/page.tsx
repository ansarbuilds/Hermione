import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getWorkspace } from "@/lib/workspace";
import { readPageVersions } from "@/lib/local-store";
import { WikiPageView } from "@/views/wiki-page-view";

type Params = { workspace: string; slug: string };

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { workspace: workspaceSlug, slug } = await params;
  const result = await getWorkspace(workspaceSlug);
  const page = result?.workspace.pages.find((item) => item.slug === slug);
  return { title: page?.title ?? slug };
}

export default async function HandbookPage({
  params,
  searchParams,
}: {
  params: Promise<Params>;
  searchParams: Promise<{ version?: string }>;
}) {
  const { workspace: slug, slug: pageSlug } = await params;
  const { version } = await searchParams;
  const result = await getWorkspace(slug);
  if (!result) notFound();
  const { workspace } = result;
  const page = workspace.pages.find((item) => item.slug === pageSlug);
  if (!page) notFound();
  const versions = await readPageVersions(workspace.slug, page.id);
  return <WikiPageView workspace={workspace} pageSlug={pageSlug} version={version} versions={versions} />;
}

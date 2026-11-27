import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { Workspace } from "@hermione/domain";
import { listWorkspaces, readWorkspace } from "@/lib/local-store";
import { getWorkspace } from "@/lib/workspace";
import { PortfolioView } from "@/views/portfolio-view";

export const metadata: Metadata = { title: "All projects" };

export default async function PortfolioPage({ params }: { params: Promise<{ workspace: string }> }) {
  const { workspace: slug } = await params;
  const result = await getWorkspace(slug);
  if (!result) notFound();
  const projects = (await Promise.all((await listWorkspaces()).map((item) => readWorkspace(item.slug)))).filter((item): item is Workspace => Boolean(item));
  return <PortfolioView workspace={result.workspace} projects={projects} />;
}

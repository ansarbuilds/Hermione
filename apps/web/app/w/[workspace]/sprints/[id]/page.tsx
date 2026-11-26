import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getWorkspace } from "@/lib/workspace";
import { SprintReportView } from "@/views/sprint-report-view";

type Params = { workspace: string; id: string };

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { workspace: slug, id } = await params;
  const result = await getWorkspace(slug);
  const sprint = result?.workspace.sprints?.find((item) => item.id === id);
  return { title: sprint ? `${sprint.name} report` : "Sprint report" };
}

export default async function SprintReport({ params }: { params: Promise<Params> }) {
  const { workspace: slug, id } = await params;
  const result = await getWorkspace(slug);
  if (!result) notFound();
  const { workspace } = result;
  return <SprintReportView workspace={workspace} sprintId={id} />;
}

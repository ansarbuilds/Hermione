import { notFound, redirect } from "next/navigation";
import { getWorkspace } from "@/lib/workspace";

export default async function WorkspaceIndex({
  params,
}: {
  params: Promise<{ workspace: string }>;
}) {
  const { workspace: slug } = await params;
  const result = await getWorkspace(slug);
  if (!result) notFound();
  redirect(`/w/${slug}/board`);
}

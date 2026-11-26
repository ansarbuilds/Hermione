import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getWorkspace } from "@/lib/workspace";
import { BoardView } from "@/views/board-view";

export const metadata: Metadata = { title: "Board" };

export default async function BoardPage({
  params,
  searchParams,
}: {
  params: Promise<{ workspace: string }>;
  searchParams: Promise<{ peek?: string }>;
}) {
  const { workspace: slug } = await params;
  const { peek } = await searchParams;
  const result = await getWorkspace(slug);
  if (!result) notFound();
  return <BoardView workspace={result.workspace} canSave={result.source === "local"} peek={peek} />;
}

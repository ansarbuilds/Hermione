import type { Metadata } from "next";
import { redirect } from "next/navigation";

export const metadata: Metadata = { title: "Backlog" };

/** The backlog moved onto the board; keep old links working. */
export default async function BacklogPage({ params }: { params: Promise<{ workspace: string }> }) {
  const { workspace } = await params;
  redirect(`/w/${workspace}/board#backlog`);
}

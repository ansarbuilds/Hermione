import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getWorkspace } from "@/lib/workspace";
import { HomeView } from "@/views/home-view";

export const metadata: Metadata = { title: "Home" };

export default async function Home({ params }: { params: Promise<{ workspace: string }> }) {
  const { workspace: slug } = await params;
  const result = await getWorkspace(slug);
  if (!result) notFound();
  const { workspace } = result;
  return <HomeView workspace={workspace} />;
}

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getWorkspace } from "@/lib/workspace";
import { MyDayView } from "@/views/my-day-view";

export const metadata: Metadata = { title: "My day" };

export default async function MyDayPage({ params }: { params: Promise<{ workspace: string }> }) {
  const { workspace: slug } = await params;
  const result = await getWorkspace(slug);
  if (!result) notFound();
  const { workspace } = result;
  return <MyDayView workspace={workspace} />;
}

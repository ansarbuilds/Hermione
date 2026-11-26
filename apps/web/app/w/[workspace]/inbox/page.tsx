import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getWorkspace } from "@/lib/workspace";
import { InboxView } from "@/views/inbox-view";

export const metadata: Metadata = { title: "Inbox" };

export default async function InboxPage({ params }: { params: Promise<{ workspace: string }> }) {
  const { workspace: slug } = await params;
  const result = await getWorkspace(slug);
  if (!result) notFound();
  const { workspace } = result;
  return <InboxView workspace={workspace} />;
}

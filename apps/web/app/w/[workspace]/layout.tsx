import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { getWorkspace } from "@/lib/workspace";
import { lastOpenedWorkspace, rememberOpened } from "@/lib/local-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function WorkspaceLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ workspace: string }>;
}) {
  const { workspace: slug } = await params;
  const result = await getWorkspace(slug);
  if (!result) notFound();
  // Remember which workspace was open last, writing only when it changes.
  if ((await lastOpenedWorkspace()) !== slug) await rememberOpened(slug).catch(() => {});

  return (
    <AppShell workspace={result.workspace}>
      {children}
    </AppShell>
  );
}

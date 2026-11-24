import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { getWorkspace } from "@/lib/workspace";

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

  return (
    <AppShell workspace={result.workspace} source={result.source}>
      {children}
    </AppShell>
  );
}

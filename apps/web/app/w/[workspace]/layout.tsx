import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { getWorkspace } from "@/lib/workspace";
import { lastOpenedWorkspace, readProfile, rememberOpened } from "@/lib/local-store";
import { redirect } from "next/navigation";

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
  // First run: ask who's using Hermione before showing any workspace.
  if (!(await readProfile())) redirect("/welcome");
  // Remember which workspace was open last, writing only when it changes.
  if ((await lastOpenedWorkspace()) !== slug) await rememberOpened(slug).catch(() => {});

  return (
    <AppShell workspace={result.workspace}>
      {children}
    </AppShell>
  );
}

import type { Metadata } from "next";
import { CaptureForm } from "@/components/capture-form";
import { lastOpenedWorkspace, listWorkspaces } from "@/lib/local-store";

export const metadata: Metadata = { title: "Quick capture" };
export const dynamic = "force-dynamic";

export default async function CapturePage() {
  const [workspaces, last] = await Promise.all([listWorkspaces(), lastOpenedWorkspace()]);
  return (
    <main className="capture">
      <CaptureForm workspaces={workspaces} initial={last ?? workspaces[0]?.slug ?? ""} />
    </main>
  );
}

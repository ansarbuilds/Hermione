import type { Metadata } from "next";
import { listWorkspaces } from "@/lib/local-store";
import { NewProjectView } from "@/views/new-project-view";

export const metadata: Metadata = { title: "New project" };
export const dynamic = "force-dynamic";

export default async function NewProject() {
  return <NewProjectView workspaces={await listWorkspaces()} />;
}

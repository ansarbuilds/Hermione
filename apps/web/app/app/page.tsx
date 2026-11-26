import { redirect } from "next/navigation";
import { lastOpenedWorkspace } from "@/lib/local-store";

export const dynamic = "force-dynamic";

/** Where the desktop app opens: the workspace used last, or a new one. */
export default async function AppEntry() {
  const slug = await lastOpenedWorkspace();
  redirect(slug ? `/w/${slug}` : "/new");
}

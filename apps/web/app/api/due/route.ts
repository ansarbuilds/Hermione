import type { Workspace } from "@hermione/domain";
import { dueItems } from "@/lib/due";
import { listWorkspaces, readWorkspace } from "@/lib/local-store";

export const dynamic = "force-dynamic";

/** Open issues assigned to you that are due today or late, across projects. Used for desktop reminders. */
export async function GET() {
  const workspaces = (await Promise.all((await listWorkspaces()).map((item) => readWorkspace(item.slug)))).filter((item): item is Workspace => Boolean(item));
  return Response.json(dueItems(workspaces));
}

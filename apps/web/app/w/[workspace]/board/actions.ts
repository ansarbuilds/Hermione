"use server";

import { revalidatePath } from "next/cache";
import { saveBoardMove } from "@/lib/board-store";
import { getWorkspace } from "@/lib/workspace";

export async function moveIssue(slug: string, issueId: string, statusId: string) {
  const result = await getWorkspace(slug);
  if (!result) throw new Error("Workspace not found");
  if (result.source !== "fixture") throw new Error("Saving moves to Postgres is not supported yet");

  const { workspace } = result;
  if (!workspace.issues.some((issue) => issue.id === issueId)) throw new Error("Unknown issue");
  if (!workspace.workflow.statuses.some((status) => status.id === statusId)) {
    throw new Error("Unknown status");
  }

  await saveBoardMove(slug, issueId, statusId);
  revalidatePath(`/w/${slug}`, "layout");
}

"use server";

import { revalidatePath } from "next/cache";
import { can } from "@hermione/domain";
import { saveIssue } from "@/lib/local-store";
import { currentMember, getWorkspace } from "@/lib/workspace";

export async function moveIssue(slug: string, issueId: string, statusId: string) {
  const result = await getWorkspace(slug);
  if (!result) throw new Error("Workspace not found");
  if (result.source !== "fixture") throw new Error("Saving moves to Postgres is not supported yet");

  const { workspace } = result;
  const member = currentMember(workspace);
  if (!member || !can(member.membership, "issue.transition")) throw new Error("Not allowed");
  const issue = workspace.issues.find((item) => item.id === issueId);
  if (!issue) throw new Error("Unknown issue");
  if (!workspace.workflow.statuses.some((status) => status.id === statusId)) {
    throw new Error("Unknown status");
  }

  await saveIssue(slug, { ...issue, statusId, updatedAt: new Date().toISOString() });
  revalidatePath(`/w/${slug}`, "layout");
}

"use server";

import { attempt } from "@/lib/attempt";
import { commit } from "@/lib/commit";

// Rules live in @hermione/core; each action is one change.

export async function moveIssue(slug: string, issueId: string, statusId: string, beforeId: string | null = null) {
  return attempt(() => commit(slug, { type: "issue.move", issueId, statusId, beforeId }));
}

export async function quickCreateIssue(slug: string, statusId: string, summary: string) {
  return attempt(async () => (await commit(slug, { type: "issue.create", fields: { summary, statusId }, placement: "board" })).key);
}

export async function setWipLimit(slug: string, statusId: string, limit: number | null) {
  return attempt(() => commit(slug, { type: "board.wip", statusId, limit }));
}

"use server";

import { attempt } from "@/lib/attempt";
import { commit } from "@/lib/commit";

// Goals (C28): one change each; rules live in @hermione/core.

export async function saveGoal(slug: string, input: { id?: string; title: string; quarter: string; description?: string }) {
  return attempt(async () => (await commit(slug, { type: "goal.save", ...input })).id);
}

export async function deleteGoal(slug: string, goalId: string) {
  return attempt(() => commit(slug, { type: "goal.delete", goalId }));
}

export async function linkGoal(slug: string, issueIds: string[], goalId: string | null) {
  return attempt(() => commit(slug, { type: "goal.link", issueIds, goalId }));
}

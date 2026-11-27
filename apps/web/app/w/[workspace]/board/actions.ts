"use server";

import { attempt } from "@/lib/attempt";
import { commit } from "@/lib/commit";
import { readWorkspace } from "@/lib/local-store";
import { currentMember, parseQuickAdd } from "@hermione/core";

// Rules live in @hermione/core; each action is one change.

export async function moveIssue(slug: string, issueId: string, statusId: string, beforeId: string | null = null) {
  return attempt(() => commit(slug, { type: "issue.move", issueId, statusId, beforeId }));
}

/** Create from quick-add shorthand: "Fix login tomorrow p1 @sam #web 3pts" (C2). */
export async function quickCreateIssue(slug: string, statusId: string | null, text: string, capture = false) {
  return attempt(async () => {
    const workspace = await readWorkspace(slug);
    if (!workspace) throw new Error("This project no longer exists.");
    const fields = parseQuickAdd(text, workspace, currentMember(workspace)?.user.id ?? null);
    if (!fields.summary) throw new Error("Add a few words saying what needs doing.");
    return (await commit(slug, { type: "issue.create", fields: { ...fields, ...(statusId ? { statusId } : {}) }, placement: capture ? "top" : "board", triage: capture, ...(capture ? { via: "quick capture" } : {}) })).key;
  });
}

export async function setWipLimit(slug: string, statusId: string, limit: number | null) {
  return attempt(() => commit(slug, { type: "board.wip", statusId, limit }));
}

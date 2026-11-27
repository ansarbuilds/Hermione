"use server";

import { attempt } from "@/lib/attempt";
import { commit } from "@/lib/commit";

export async function triage(slug: string, issueIds: string[], decision: "accept" | "snooze" | "decline", until?: string) {
  return attempt(() => commit(slug, { type: "issue.triage", issueIds, decision, until }));
}

export async function setTriage(slug: string, on: boolean) {
  return attempt(() => commit(slug, { type: "project.triage", on }));
}

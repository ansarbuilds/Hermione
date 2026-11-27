"use server";

import type { AutomationInput } from "@hermione/core";
import { attempt } from "@/lib/attempt";
import { commit } from "@/lib/commit";

// Automation rules (C27).

export async function saveAutomation(slug: string, rule: AutomationInput) {
  return attempt(async () => (await commit(slug, { type: "automation.save", rule })).id);
}

export async function deleteAutomation(slug: string, id: string) {
  return attempt(() => commit(slug, { type: "automation.delete", id }));
}

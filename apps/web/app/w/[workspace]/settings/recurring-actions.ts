"use server";

import { revalidatePath } from "next/cache";
import type { RecurringInput } from "@hermione/core";
import { attempt } from "@/lib/attempt";
import { commit } from "@/lib/commit";

export async function saveRecurring(slug: string, rule: RecurringInput) {
  return attempt(() => commit(slug, { type: "recurring.save", rule }));
}

export async function deleteRecurring(slug: string, id: string) {
  return attempt(() => commit(slug, { type: "recurring.delete", id }));
}

/** Make any recurring issues due by today (on this device's calendar). */
export async function runRecurring(slug: string, today: string) {
  return attempt(async () => {
    const made = await commit(slug, { type: "recurring.run", today });
    if (made.length) revalidatePath(`/w/${slug}`, "layout");
    return made;
  });
}

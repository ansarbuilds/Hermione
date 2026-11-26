"use server";

import { revalidatePath } from "next/cache";
import { attempt } from "@/lib/attempt";
import { readProfile, saveProfile } from "@/lib/local-store";

export type ProfileInput = { name: string; handle: string; role: string; focus: string[] };

function clean(input: ProfileInput) {
  const name = input.name.trim().replace(/\s+/g, " ").slice(0, 60);
  if (!name) throw new Error("Add your name.");
  const handle = (input.handle.trim() || name.split(" ")[0] || "me").toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 24);
  if (handle.length < 2) throw new Error("A nickname needs at least two letters or numbers.");
  return {
    name,
    handle,
    role: input.role.trim().slice(0, 60),
    focus: input.focus.filter((item) => typeof item === "string").map((item) => item.slice(0, 40)).slice(0, 6),
  };
}

/** Save who's using Hermione. Their name replaces the sample owner's everywhere. */
export async function saveYou(input: ProfileInput) {
  return attempt(async () => {
    const previous = await readProfile();
    await saveProfile({ ...clean(input), setupAt: previous?.setupAt ?? new Date().toISOString() });
    revalidatePath("/", "layout");
  });
}

"use server";

import { attempt } from "@/lib/attempt";
import { searchItems } from "@/lib/palette-items";
import { getWorkspace } from "@/lib/workspace";

export async function paletteItems(slug: string) {
  return attempt(async () => {
    const result = await getWorkspace(slug);
    if (!result) throw new Error("This project no longer exists.");
    return searchItems(result.workspace);
  });
}

import { attempt } from "@/lib/attempt";
import { searchItems } from "@/lib/palette-items";
import { loadWorkspace } from "../data";

// Stands in for apps/web/app/palette-actions.ts.

export async function paletteItems(slug: string) {
  return attempt(async () => {
    const workspace = await loadWorkspace(slug);
    if (!workspace) throw new Error("This project no longer exists.");
    return searchItems(workspace);
  });
}

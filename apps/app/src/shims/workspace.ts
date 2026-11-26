import type { Workspace } from "@hermione/domain";
import { readWorkspace } from "../data";

export { currentMember } from "@hermione/core";
export type WorkspaceSource = "local";
export type LoadedWorkspace = { workspace: Workspace; source: WorkspaceSource };

export async function getWorkspace(slug: string): Promise<LoadedWorkspace | null> {
  const workspace = await readWorkspace(slug);
  return workspace ? { workspace, source: "local" } : null;
}

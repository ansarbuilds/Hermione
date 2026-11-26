import "server-only";
import { cache } from "react";
import type { Workspace } from "@hermione/domain";
import { readWorkspace } from "./local-store";

export type WorkspaceSource = "local";

export type LoadedWorkspace = {
  workspace: Workspace;
  source: WorkspaceSource;
};

export const getWorkspace = cache(async (slug: string): Promise<LoadedWorkspace | null> => {
  const workspace = await readWorkspace(slug);
  return workspace ? { workspace, source: "local" } : null;
});

export { currentMember } from "@hermione/core";

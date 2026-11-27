import "server-only";
import { cache } from "react";
import type { Workspace } from "@hermione/domain";
import { currentMember, forViewer } from "@hermione/core";
import { readWorkspace } from "./local-store";

export type WorkspaceSource = "local";

export type LoadedWorkspace = {
  workspace: Workspace;
  source: WorkspaceSource;
};

export const getWorkspace = cache(async (slug: string): Promise<LoadedWorkspace | null> => {
  const workspace = await readWorkspace(slug);
  // Other people's private pages (C35) never reach a view.
  return workspace ? { workspace: forViewer(workspace, currentMember(workspace)?.user.id ?? null), source: "local" } : null;
});

export { currentMember } from "@hermione/core";

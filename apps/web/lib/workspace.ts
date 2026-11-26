import "server-only";
import { cache } from "react";
import type { Membership, User, Workspace } from "@hermione/domain";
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

// One person uses the workspace. Changes are saved as that person.
export function currentMember(workspace: Workspace): { user: User; membership: Membership } | null {
  const membership =
    workspace.memberships.find((item) => item.orgRole === "owner") ?? workspace.memberships[0];
  const user = membership && workspace.users.find((item) => item.id === membership.userId);
  return user && membership ? { user, membership } : null;
}

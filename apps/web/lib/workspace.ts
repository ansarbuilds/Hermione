import "server-only";
import { cache } from "react";
import { demoWorkspace, type Membership, type User, type Workspace } from "@hermione/domain";
import { readLocalChanges } from "./local-store";

export type WorkspaceSource = "local";

export type LoadedWorkspace = {
  workspace: Workspace;
  source: WorkspaceSource;
};

export const getWorkspace = cache(async (slug: string): Promise<LoadedWorkspace | null> => {
  if (slug !== demoWorkspace.slug) return null;
  const { issues: saved, pages: savedPages, legacyMoves } = await readLocalChanges(slug);
  const statusIds = new Set(demoWorkspace.workflow.statuses.map((status) => status.id));
  const sampleIds = new Set(demoWorkspace.issues.map((issue) => issue.id));
  const issues = [
    ...demoWorkspace.issues.map((issue) => {
      if (saved[issue.id]) return saved[issue.id];
      const statusId = legacyMoves[issue.id];
      return statusId && statusIds.has(statusId) ? { ...issue, statusId } : issue;
    }),
    ...Object.values(saved).filter((issue) => !sampleIds.has(issue.id)),
  ];
  const samplePageIds = new Set(demoWorkspace.pages.map((page) => page.id));
  const pages = [
    ...demoWorkspace.pages.map((page) => savedPages[page.id] ?? page),
    ...Object.values(savedPages).filter((page) => !samplePageIds.has(page.id)),
  ];
  return { workspace: { ...demoWorkspace, issues, pages }, source: "local" };
});

// One person uses the workspace. Changes are saved as that person.
export function currentMember(workspace: Workspace): { user: User; membership: Membership } | null {
  const membership =
    workspace.memberships.find((item) => item.orgRole === "owner") ?? workspace.memberships[0];
  const user = membership && workspace.users.find((item) => item.id === membership.userId);
  return user && membership ? { user, membership } : null;
}

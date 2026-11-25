import "server-only";
import { cache } from "react";
import { demoWorkspace, type Membership, type User, type Workspace } from "@hermione/domain";
import { loadWorkspace } from "@hermione/db";
import { readLocalChanges } from "./local-store";

export type WorkspaceSource = "database" | "fixture";

export type LoadedWorkspace = {
  workspace: Workspace;
  source: WorkspaceSource;
};

export const getWorkspace = cache(async (slug: string): Promise<LoadedWorkspace | null> => {
  if (process.env.DATABASE_URL) {
    try {
      const workspace = await loadWorkspace(slug);
      if (workspace) return { workspace, source: "database" };
    } catch (error) {
      const message = error instanceof Error ? error.message : "unknown error";
      console.error(`Postgres load failed for "${slug}": ${message}`);
    }
  }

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
  return { workspace: { ...demoWorkspace, issues, pages }, source: "fixture" };
});

// There is no sign-in yet. Until there is, changes are made as the workspace owner.
export function currentMember(workspace: Workspace): { user: User; membership: Membership } | null {
  const membership =
    workspace.memberships.find((item) => item.orgRole === "owner") ?? workspace.memberships[0];
  const user = membership && workspace.users.find((item) => item.id === membership.userId);
  return user && membership ? { user, membership } : null;
}

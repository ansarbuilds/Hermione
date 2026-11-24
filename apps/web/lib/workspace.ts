import "server-only";
import { cache } from "react";
import { demoWorkspace, type Workspace } from "@hermione/domain";
import { loadWorkspace } from "@hermione/db";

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
  return { workspace: demoWorkspace, source: "fixture" };
});

import "server-only";
import { cache } from "react";
import { demoWorkspace, type Workspace } from "@hermione/domain";
import { loadWorkspace } from "@hermione/db";
import { readBoardMoves } from "./board-store";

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
  const moves = await readBoardMoves(slug);
  const statusIds = new Set(demoWorkspace.workflow.statuses.map((status) => status.id));
  const workspace: Workspace = {
    ...demoWorkspace,
    issues: demoWorkspace.issues.map((issue) => {
      const statusId = moves[issue.id];
      return statusId && statusIds.has(statusId) ? { ...issue, statusId } : issue;
    }),
  };
  return { workspace, source: "fixture" };
});

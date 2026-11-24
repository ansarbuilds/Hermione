import type { Action, Actor } from "./types";

const contributorActions = new Set<Action>([
  "issue.create",
  "issue.edit",
  "issue.transition",
  "issue.comment",
  "page.create",
  "page.edit",
  "page.publish",
  "page.comment",
]);

const viewerActions = new Set<Action>(["issue.comment", "page.comment"]);

export function can(actor: Actor, action: Action): boolean {
  if (actor.orgRole === "guest") return false;
  if (actor.orgRole === "owner" || actor.orgRole === "admin") return true;
  if (action === "workspace.manage") return false;

  const projectRole = actor.projectRole ?? "viewer";
  if (action === "project.manage" || action === "board.manage") {
    return projectRole === "admin";
  }
  if (projectRole === "admin") return true;
  if (projectRole === "contributor") return contributorActions.has(action);
  return viewerActions.has(action);
}

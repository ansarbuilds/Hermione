import type { Sprint, Workspace } from "@hermione/domain";
import { withChanges } from "./activity";
import { CoreError, type Ctx, invalid } from "./context";
import { findIssue } from "./issues";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export type SprintInput = { name: string; goal: string; startsOn: string; endsOn: string };
export type ReleaseInput = { id?: string; name: string; description: string; releaseOn: string };

function sprintIn(workspace: Workspace, id: string): Sprint {
  const sprint = (workspace.sprints ?? []).find((item) => item.id === id);
  if (!sprint) throw new CoreError("That sprint no longer exists.", "not_found");
  return sprint;
}

/** `workspace.sprint` is always the active sprint. */
function syncActive(workspace: Workspace) {
  workspace.sprint = (workspace.sprints ?? []).find((sprint) => sprint.state === "active") ?? null;
}

function checked(input: SprintInput) {
  const name = input.name.trim().slice(0, 80);
  if (!name) invalid("Name the sprint.");
  if (!DATE.test(input.startsOn) || !DATE.test(input.endsOn)) invalid("Pick a start and an end date.");
  if (input.endsOn < input.startsOn) invalid("The sprint has to end after it starts.");
  return { name, goal: input.goal.trim().slice(0, 400), startsOn: input.startsOn, endsOn: input.endsOn };
}

export function createSprint(workspace: Workspace, input: SprintInput, ctx: Ctx): Sprint {
  const sprint: Sprint = { id: ctx.id(), state: "future", ...checked(input) };
  workspace.sprints = [...(workspace.sprints ?? []), sprint];
  return sprint;
}

export function updateSprint(workspace: Workspace, id: string, input: SprintInput) {
  Object.assign(sprintIn(workspace, id), checked(input));
  syncActive(workspace);
}

export function startSprint(workspace: Workspace, id: string) {
  if ((workspace.sprints ?? []).some((sprint) => sprint.state === "active")) invalid("Complete the active sprint before starting another.");
  const sprint = sprintIn(workspace, id);
  if (sprint.state !== "future") invalid("Only a planned sprint can start.");
  sprint.state = "active";
  syncActive(workspace);
}

/**
 * Close the active sprint. Unfinished issues go to `destination`: "backlog",
 * the id of a planned sprint, or "new" for a fresh two-week sprint.
 */
export function completeSprint(workspace: Workspace, id: string, destination: string, ctx: Ctx) {
  const sprint = sprintIn(workspace, id);
  if (sprint.state !== "active") invalid("Only the active sprint can be completed.");
  const doneIds = new Set(workspace.workflow.statuses.filter((status) => status.category === "done").map((status) => status.id));
  const inSprint = workspace.issues.filter((issue) => issue.sprintId === id && !issue.archived);
  const finished = inSprint.filter((issue) => doneIds.has(issue.statusId));
  const unfinished = inSprint.filter((issue) => !doneIds.has(issue.statusId));
  let target: string | null = null;
  if (destination === "new") {
    const start = new Date(ctx.now);
    const next: Sprint = {
      id: ctx.id(),
      name: `${sprint.name} (continued)`.slice(0, 80),
      goal: sprint.goal,
      state: "future",
      startsOn: start.toISOString().slice(0, 10),
      endsOn: new Date(start.getTime() + 13 * 86_400_000).toISOString().slice(0, 10),
    };
    workspace.sprints = [...(workspace.sprints ?? []), next];
    target = next.id;
  } else if (destination !== "backlog") {
    const planned = sprintIn(workspace, destination);
    if (planned.state !== "future") invalid("Pick a planned sprint for the unfinished issues.");
    target = planned.id;
  }
  for (const issue of unfinished) {
    const [index] = findIssue(workspace, issue.id);
    workspace.issues[index] = withChanges(workspace, issue, { ...issue, sprintId: target }, ctx);
  }
  const points = (list: typeof inSprint) => list.reduce((sum, issue) => sum + (issue.storyPoints ?? 0), 0);
  sprint.state = "closed";
  sprint.completedAt = ctx.now;
  sprint.report = {
    committedPoints: points(inSprint),
    completedPoints: points(finished),
    completedIssueIds: finished.map((issue) => issue.id),
    carriedIssueIds: unfinished.map((issue) => issue.id),
  };
  syncActive(workspace);
}

export function deleteSprint(workspace: Workspace, id: string) {
  const sprint = sprintIn(workspace, id);
  if (sprint.state !== "future") invalid("Only a planned sprint can be deleted.");
  workspace.sprints = (workspace.sprints ?? []).filter((item) => item.id !== id);
  for (const issue of workspace.issues) if (issue.sprintId === id) issue.sprintId = null;
}

/** Plan issues into a sprint (or back to the backlog with null). Missing issues are skipped. */
export function moveToSprint(workspace: Workspace, issueIds: string[], sprintId: string | null, ctx: Ctx) {
  if (sprintId && sprintIn(workspace, sprintId).state === "closed") invalid("That sprint is closed.");
  for (const issueId of issueIds) {
    const index = workspace.issues.findIndex((issue) => issue.id === issueId);
    const issue = workspace.issues[index];
    if (issue) workspace.issues[index] = withChanges(workspace, issue, { ...issue, sprintId }, ctx);
  }
}

/** Roadmap dates: when work starts and when it's due. */
export function setDates(workspace: Workspace, issueId: string, startOn: string | null, dueOn: string | null, ctx: Ctx) {
  if ((startOn && !DATE.test(startOn)) || (dueOn && !DATE.test(dueOn))) invalid("Use valid dates.");
  if (startOn && dueOn && dueOn < startOn) invalid("The end has to come after the start.");
  const [index, issue] = findIssue(workspace, issueId);
  workspace.issues[index] = withChanges(workspace, issue, { ...issue, startOn, dueOn }, ctx);
}

// ---------------------------------------------------------------- releases

export function saveRelease(workspace: Workspace, input: ReleaseInput, ctx: Ctx): string {
  const name = input.name.trim().slice(0, 60);
  if (!name) invalid("Name the release.");
  if (input.releaseOn && !DATE.test(input.releaseOn)) invalid("Use a valid date.");
  const releases = workspace.releases ?? [];
  const values = { name, description: input.description.trim().slice(0, 400), releaseOn: input.releaseOn || null };
  const existing = input.id ? releases.find((release) => release.id === input.id) : undefined;
  let id = existing?.id;
  if (existing) Object.assign(existing, values);
  else {
    id = ctx.id();
    releases.push({ id, ...values, released: false });
  }
  workspace.releases = releases;
  return id!;
}

export function setReleased(workspace: Workspace, id: string, released: boolean) {
  const release = (workspace.releases ?? []).find((item) => item.id === id);
  if (release) release.released = released;
}

export function deleteRelease(workspace: Workspace, id: string) {
  workspace.releases = (workspace.releases ?? []).filter((release) => release.id !== id);
  for (const issue of workspace.issues) if (issue.releaseId === id) issue.releaseId = null;
}

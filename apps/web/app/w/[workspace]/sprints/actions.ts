"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { can, type Action, type Sprint, type Workspace } from "@hermione/domain";
import { withChanges } from "@/lib/activity";
import { attempt } from "@/lib/attempt";
import { mutateWorkspace } from "@/lib/local-store";
import { currentMember, getWorkspace } from "@/lib/workspace";

async function actor(slug: string, action: Action) {
  const result = await getWorkspace(slug);
  if (!result) throw new Error("Workspace not found.");
  const member = currentMember(result.workspace);
  if (!member || !can(member.membership, action)) throw new Error("You don't have permission to do that.");
  return member.user.id;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function checkDates(startsOn: string, endsOn: string) {
  if (!DATE.test(startsOn) || !DATE.test(endsOn)) throw new Error("Pick a start and an end date.");
  if (endsOn < startsOn) throw new Error("The sprint has to end after it starts.");
}

function sprintIn(workspace: Workspace, id: string): Sprint {
  const sprint = (workspace.sprints ?? []).find((item) => item.id === id);
  if (!sprint) throw new Error("That sprint no longer exists.");
  return sprint;
}

function done(slug: string) {
  revalidatePath(`/w/${slug}`, "layout");
}

export async function createSprint(slug: string, input: { name: string; goal: string; startsOn: string; endsOn: string }) {
  return attempt(async () => {
    await actor(slug, "board.manage");
    const name = input.name.trim().slice(0, 80);
    if (!name) throw new Error("Name the sprint.");
    checkDates(input.startsOn, input.endsOn);
    await mutateWorkspace(slug, (workspace) => {
      workspace.sprints = [
        ...(workspace.sprints ?? []),
        { id: randomUUID(), name, goal: input.goal.trim().slice(0, 400), state: "future", startsOn: input.startsOn, endsOn: input.endsOn },
      ];
    });
    done(slug);
  });
}

export async function updateSprint(slug: string, id: string, input: { name: string; goal: string; startsOn: string; endsOn: string }) {
  return attempt(async () => {
    await actor(slug, "board.manage");
    const name = input.name.trim().slice(0, 80);
    if (!name) throw new Error("Name the sprint.");
    checkDates(input.startsOn, input.endsOn);
    await mutateWorkspace(slug, (workspace) => {
      Object.assign(sprintIn(workspace, id), { name, goal: input.goal.trim().slice(0, 400), startsOn: input.startsOn, endsOn: input.endsOn });
    });
    done(slug);
  });
}

export async function startSprint(slug: string, id: string) {
  return attempt(async () => {
    await actor(slug, "board.manage");
    await mutateWorkspace(slug, (workspace) => {
      if ((workspace.sprints ?? []).some((sprint) => sprint.state === "active")) {
        throw new Error("Complete the active sprint before starting another.");
      }
      const sprint = sprintIn(workspace, id);
      if (sprint.state !== "future") throw new Error("Only a planned sprint can start.");
      sprint.state = "active";
    });
    done(slug);
  });
}

/**
 * Close the active sprint. Unfinished issues go to `destination`: "backlog",
 * the id of a planned sprint, or "new" for a fresh sprint after this one.
 */
export async function completeSprint(slug: string, id: string, destination: string) {
  return attempt(async () => {
    const userId = await actor(slug, "board.manage");
    await mutateWorkspace(slug, (workspace) => {
      const sprint = sprintIn(workspace, id);
      if (sprint.state !== "active") throw new Error("Only the active sprint can be completed.");
      const doneIds = new Set(workspace.workflow.statuses.filter((status) => status.category === "done").map((status) => status.id));
      const inSprint = workspace.issues.filter((issue) => issue.sprintId === id && !issue.archived);
      const finished = inSprint.filter((issue) => doneIds.has(issue.statusId));
      const unfinished = inSprint.filter((issue) => !doneIds.has(issue.statusId));
      let target: string | null = null;
      if (destination === "new") {
        const start = new Date();
        const end = new Date(Date.now() + 13 * 86400000);
        const next: Sprint = {
          id: randomUUID(),
          name: `${sprint.name} (continued)`.slice(0, 80),
          goal: sprint.goal,
          state: "future",
          startsOn: start.toISOString().slice(0, 10),
          endsOn: end.toISOString().slice(0, 10),
        };
        workspace.sprints = [...(workspace.sprints ?? []), next];
        target = next.id;
      } else if (destination !== "backlog") {
        const planned = sprintIn(workspace, destination);
        if (planned.state !== "future") throw new Error("Pick a planned sprint for the unfinished issues.");
        target = planned.id;
      }
      for (const issue of unfinished) {
        const index = workspace.issues.findIndex((item) => item.id === issue.id);
        workspace.issues[index] = withChanges(workspace, issue, { ...issue, sprintId: target }, userId);
      }
      const points = (list: typeof inSprint) => list.reduce((sum, issue) => sum + (issue.storyPoints ?? 0), 0);
      sprint.state = "closed";
      sprint.completedAt = new Date().toISOString();
      sprint.report = {
        committedPoints: points(inSprint),
        completedPoints: points(finished),
        completedIssueIds: finished.map((issue) => issue.id),
        carriedIssueIds: unfinished.map((issue) => issue.id),
      };
    });
    done(slug);
  });
}

export async function deleteSprint(slug: string, id: string) {
  return attempt(async () => {
    await actor(slug, "board.manage");
    await mutateWorkspace(slug, (workspace) => {
      const sprint = sprintIn(workspace, id);
      if (sprint.state !== "future") throw new Error("Only a planned sprint can be deleted.");
      workspace.sprints = (workspace.sprints ?? []).filter((item) => item.id !== id);
      for (const issue of workspace.issues) if (issue.sprintId === id) issue.sprintId = null;
    });
    done(slug);
  });
}

export async function moveToSprint(slug: string, issueIds: string[], sprintId: string | null) {
  return attempt(async () => {
    const userId = await actor(slug, "issue.edit");
    await mutateWorkspace(slug, (workspace) => {
      if (sprintId && sprintIn(workspace, sprintId).state === "closed") throw new Error("That sprint is closed.");
      for (const issueId of issueIds) {
        const index = workspace.issues.findIndex((issue) => issue.id === issueId);
        const issue = workspace.issues[index];
        if (issue) workspace.issues[index] = withChanges(workspace, issue, { ...issue, sprintId }, userId);
      }
    });
    done(slug);
  });
}

// ---------------------------------------------------------------- releases

export async function saveRelease(slug: string, input: { id?: string; name: string; description: string; releaseOn: string }) {
  return attempt(async () => {
    await actor(slug, "project.manage");
    const name = input.name.trim().slice(0, 60);
    if (!name) throw new Error("Name the release.");
    if (input.releaseOn && !DATE.test(input.releaseOn)) throw new Error("Use a valid date.");
    await mutateWorkspace(slug, (workspace) => {
      const releases = workspace.releases ?? [];
      const existing = input.id ? releases.find((release) => release.id === input.id) : undefined;
      if (existing) Object.assign(existing, { name, description: input.description.trim().slice(0, 400), releaseOn: input.releaseOn || null });
      else releases.push({ id: randomUUID(), name, description: input.description.trim().slice(0, 400), releaseOn: input.releaseOn || null, released: false });
      workspace.releases = releases;
    });
    done(slug);
  });
}

export async function setReleased(slug: string, id: string, released: boolean) {
  return attempt(async () => {
    await actor(slug, "project.manage");
    await mutateWorkspace(slug, (workspace) => {
      const release = (workspace.releases ?? []).find((item) => item.id === id);
      if (release) release.released = released;
    });
    done(slug);
  });
}

export async function deleteRelease(slug: string, id: string) {
  return attempt(async () => {
    await actor(slug, "project.manage");
    await mutateWorkspace(slug, (workspace) => {
      workspace.releases = (workspace.releases ?? []).filter((release) => release.id !== id);
      for (const issue of workspace.issues) if (issue.releaseId === id) issue.releaseId = null;
    });
    done(slug);
  });
}

// ---------------------------------------------------------------- roadmap

export async function setDates(slug: string, issueId: string, startOn: string | null, dueOn: string | null) {
  return attempt(async () => {
    const userId = await actor(slug, "issue.edit");
    if ((startOn && !DATE.test(startOn)) || (dueOn && !DATE.test(dueOn))) throw new Error("Use valid dates.");
    if (startOn && dueOn && dueOn < startOn) throw new Error("The end has to come after the start.");
    await mutateWorkspace(slug, (workspace) => {
      const index = workspace.issues.findIndex((issue) => issue.id === issueId);
      const issue = workspace.issues[index];
      if (!issue) throw new Error("That issue no longer exists.");
      workspace.issues[index] = withChanges(workspace, issue, { ...issue, startOn, dueOn }, userId);
    });
    done(slug);
  });
}

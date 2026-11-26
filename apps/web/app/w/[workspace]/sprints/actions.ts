"use server";

import type { ReleaseInput, SprintInput } from "@hermione/core";
import { attempt } from "@/lib/attempt";
import { commit } from "@/lib/commit";

// Rules live in @hermione/core (sprints.ts); each action is one change.

export async function createSprint(slug: string, input: SprintInput) {
  return attempt(async () => void (await commit(slug, { type: "sprint.create", ...input })));
}

export async function updateSprint(slug: string, id: string, input: SprintInput) {
  return attempt(() => commit(slug, { type: "sprint.update", sprintId: id, ...input }));
}

export async function startSprint(slug: string, id: string) {
  return attempt(() => commit(slug, { type: "sprint.start", sprintId: id }));
}

/** Unfinished issues go to `destination`: "backlog", a planned sprint's id, or "new". */
export async function completeSprint(slug: string, id: string, destination: string) {
  return attempt(() => commit(slug, { type: "sprint.complete", sprintId: id, destination }));
}

export async function deleteSprint(slug: string, id: string) {
  return attempt(() => commit(slug, { type: "sprint.delete", sprintId: id }));
}

export async function moveToSprint(slug: string, issueIds: string[], sprintId: string | null) {
  return attempt(() => commit(slug, { type: "sprint.plan", issueIds, sprintId }));
}

export async function saveRelease(slug: string, input: ReleaseInput) {
  return attempt(async () => void (await commit(slug, { type: "release.save", ...input })));
}

export async function setReleased(slug: string, id: string, released: boolean) {
  return attempt(() => commit(slug, { type: "release.set", releaseId: id, released }));
}

export async function deleteRelease(slug: string, id: string) {
  return attempt(() => commit(slug, { type: "release.delete", releaseId: id }));
}

export async function setDates(slug: string, issueId: string, startOn: string | null, dueOn: string | null) {
  return attempt(() => commit(slug, { type: "issue.dates", issueId, startOn, dueOn }));
}

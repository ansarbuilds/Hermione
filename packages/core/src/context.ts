import { can, type Action, type Membership, type Workspace } from "@hermione/domain";

/** Who is making a change, and when. `id` makes new record ids. */
export type Ctx = { actorId: string; now: string; id: () => string };

export function context(actorId: string, at: Date = new Date(), id: () => string = () => globalThis.crypto.randomUUID()): Ctx {
  return { actorId, now: at.toISOString(), id };
}

/**
 * The time and new ids one change was given. Applying a change twice with the
 * same seed gives the same result: once on screen right away, once when it is
 * saved (see live.ts). Ids are drawn in order; a seed with too few makes more.
 */
export type Seed = { now: string; ids: string[] };

export function newSeed(at: Date = new Date()): Seed {
  return { now: at.toISOString(), ids: [] };
}

export function seededContext(actorId: string, seed: Seed): Ctx {
  let next = 0;
  return {
    actorId,
    now: seed.now,
    id: () => {
      seed.ids[next] ??= globalThis.crypto.randomUUID();
      return seed.ids[next++]!;
    },
  };
}

export type ErrorCode = "not_found" | "not_allowed" | "invalid";

/** A change was refused. `message` is written for the person using the app. */
export class CoreError extends Error {
  constructor(
    message: string,
    readonly code: ErrorCode = "invalid",
  ) {
    super(message);
    this.name = "CoreError";
  }
}

export const invalid = (message: string): never => {
  throw new CoreError(message, "invalid");
};

export function membershipOf(workspace: Workspace, userId: string): Membership | null {
  return workspace.memberships.find((membership) => membership.userId === userId) ?? null;
}

export function allowed(workspace: Workspace, ctx: Ctx, action: Action) {
  const membership = membershipOf(workspace, ctx.actorId);
  if (!membership || !can(membership, action)) throw new CoreError("You don't have permission to do that.", "not_allowed");
}

import type { Membership, User, Workspace } from "@hermione/domain";

/** One person uses a workspace: its owner. Changes are saved as them. */
export function currentMember(workspace: Workspace): { user: User; membership: Membership } | null {
  const membership = workspace.memberships.find((item) => item.orgRole === "owner") ?? workspace.memberships[0];
  const user = membership && workspace.users.find((item) => item.id === membership.userId);
  return user && membership ? { user, membership } : null;
}

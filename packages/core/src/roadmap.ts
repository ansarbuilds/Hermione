import type { Issue, Workspace } from "@hermione/domain";

/**
 * Dependencies between epics for the roadmap (C12). An epic waits on another
 * when it, or anything under it, is blocked by that epic or anything under it.
 * Links inside one epic are left out.
 */
export function epicDependencies(workspace: Workspace): Map<string, Set<string>> {
  const byId = new Map(workspace.issues.map((issue) => [issue.id, issue]));
  const epicOf = (issue: Issue | undefined): string | null => {
    for (let at = issue, hops = 0; at && hops < 10; at = at.parentId ? byId.get(at.parentId) : undefined, hops++) {
      if (at.type === "epic") return at.id;
    }
    return null;
  };
  const waits = new Map<string, Set<string>>();
  const add = (blocked: string | null, blocker: string | null) => {
    if (!blocked || !blocker || blocked === blocker) return;
    waits.set(blocked, (waits.get(blocked) ?? new Set()).add(blocker));
  };
  for (const issue of workspace.issues) {
    if (issue.archived) continue;
    for (const link of issue.links ?? []) {
      const other = byId.get(link.issueId);
      if (!other || other.archived) continue;
      if (link.type === "is_blocked_by") add(epicOf(issue), epicOf(other));
      if (link.type === "blocks") add(epicOf(other), epicOf(issue));
    }
  }
  return waits;
}

/** Epics that start before something they wait on is due to finish. */
export function dependencyWarnings(items: { id: string; key: string; startOn: string; endOn: string }[], waits: Map<string, Set<string>>): Map<string, string[]> {
  const byId = new Map(items.map((item) => [item.id, item]));
  const out = new Map<string, string[]>();
  for (const item of items) {
    for (const id of waits.get(item.id) ?? []) {
      const blocker = byId.get(id);
      if (blocker && item.startOn <= blocker.endOn) out.set(item.id, [...(out.get(item.id) ?? []), blocker.key]);
    }
  }
  return out;
}

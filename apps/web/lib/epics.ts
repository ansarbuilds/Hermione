import type { Issue } from "@hermione/domain";

/** The epic an issue sits under, following parents upward. */
export function epicOf(issue: Issue, byId: Map<string, Issue>): Issue | null {
  const seen = new Set<string>();
  let current: Issue | undefined = issue.parentId ? byId.get(issue.parentId) : undefined;
  while (current && !seen.has(current.id)) {
    if (current.type === "epic") return current;
    seen.add(current.id);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return null;
}

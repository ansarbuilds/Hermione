import { formatIssueKey, type Issue, type Page, type Workspace } from "@hermione/domain";

// Merge repair (decision 004, section 1).
//
// Two devices can each make a change that is fine alone and wrong together:
// both create issue 14, one deletes a sprint the other just put an issue in,
// one moves page A under B while the other moves B under A. The merge keeps
// both changes; this step, run every time a workspace is read, settles the
// result the same way on every device. It depends only on the data, never on
// which device or clock runs it, and its fixes are not written back: saving
// writes them like any other edit.

const byAge = (a: Issue, b: Issue) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

const unique = <T>(items: T[]): T[] => [...new Set(items)];

/** Clear the parent of the lowest id in every loop, so each tree has a root. */
function breakLoops<T extends { id: string; parentId: string | null }>(items: T[]): T[] {
  const byId = new Map(items.map((item) => [item.id, item]));
  const cut = new Set<string>();
  for (const start of [...byId.keys()].sort()) {
    const path: string[] = [];
    let at: string | null = start;
    while (at && byId.has(at) && !cut.has(at)) {
      const seen = path.indexOf(at);
      if (seen >= 0) {
        cut.add(path.slice(seen).sort()[0]!);
        break;
      }
      path.push(at);
      at = byId.get(at)!.parentId;
    }
  }
  return cut.size ? items.map((item) => (cut.has(item.id) ? { ...item, parentId: null } : item)) : items;
}

export function repair(workspace: Workspace): Workspace {
  const statuses = workspace.workflow.statuses;
  const statusIds = new Set(statuses.map((status) => status.id));
  const issueIds = new Set(workspace.issues.map((issue) => issue.id));
  const sprintIds = new Set((workspace.sprints ?? []).map((sprint) => sprint.id));
  const releaseIds = new Set((workspace.releases ?? []).map((release) => release.id));
  const pageIds = new Set(workspace.pages.map((page) => page.id));

  // Issue numbers: the older issue keeps a number two devices both used; the newer gets the next free one.
  const renumber = new Map<string, number>();
  let next = Math.max(0, ...workspace.issues.map((issue) => issue.number)) + 1;
  const taken = new Set<number>();
  for (const issue of [...workspace.issues].sort(byAge)) {
    if (taken.has(issue.number)) renumber.set(issue.id, next++);
    else taken.add(issue.number);
  }

  let issues = workspace.issues.map((issue): Issue => {
    const number = renumber.get(issue.id);
    const fixed: Issue = {
      ...issue,
      ...(number === undefined ? {} : { number, key: formatIssueKey(workspace.project.key, number) }),
      // A deleted status: the first one, so the issue stays on the board.
      statusId: statusIds.has(issue.statusId) || !statuses[0] ? issue.statusId : statuses[0].id,
      parentId: issue.parentId && issueIds.has(issue.parentId) ? issue.parentId : null,
      sprintId: issue.sprintId && sprintIds.has(issue.sprintId) ? issue.sprintId : null,
      releaseId: issue.releaseId && releaseIds.has(issue.releaseId) ? issue.releaseId : null,
      labels: unique(issue.labels ?? []),
      watcherIds: unique(issue.watcherIds ?? []),
      links: (issue.links ?? []).filter((link) => issueIds.has(link.issueId)),
    };
    return fixed;
  });
  issues = breakLoops(issues);
  if (renumber.size) issues.sort((a, b) => a.number - b.number);

  const pages = breakLoops(workspace.pages.map((page): Page => (page.parentId && !pageIds.has(page.parentId) ? { ...page, parentId: null } : page)));
  return { ...workspace, issues, pages };
}

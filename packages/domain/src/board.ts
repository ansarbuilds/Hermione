import type { Issue, Page, Status, Workspace } from "./types";

export interface BoardColumn {
  status: Status;
  issues: Issue[];
}

export interface PageNode {
  page: Page;
  children: PageNode[];
}

export function boardColumns(workspace: Workspace): BoardColumn[] {
  const statuses = [...workspace.workflow.statuses].sort((a, b) => a.position - b.position);
  const sprintId = workspace.sprint?.id;
  const issues = sprintId
    ? workspace.issues.filter((issue) => issue.sprintId === sprintId).sort((a, b) => a.rank - b.rank)
    : [];

  return statuses.map((status) => ({
    status,
    issues: issues.filter((issue) => issue.statusId === status.id),
  }));
}

export function backlogIssues(workspace: Workspace): Issue[] {
  return workspace.issues.filter((issue) => issue.sprintId === null).sort((a, b) => a.rank - b.rank);
}

export function buildPageTree(pages: Page[]): PageNode[] {
  const nodes = new Map<string, PageNode>(pages.map((page) => [page.id, { page, children: [] }]));
  const roots: PageNode[] = [];

  for (const node of nodes.values()) {
    const parent = node.page.parentId ? nodes.get(node.page.parentId) : undefined;
    if (parent && parent !== node) parent.children.push(node);
    else roots.push(node);
  }

  const sortNodes = (list: PageNode[]) => {
    list.sort(
      (a, b) => a.page.position - b.page.position || a.page.title.localeCompare(b.page.title),
    );
    for (const node of list) sortNodes(node.children);
  };

  sortNodes(roots);
  return roots;
}

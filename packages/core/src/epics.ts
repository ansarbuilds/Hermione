import type { Comment, Issue, Priority, StatusCategory, Workspace } from "@hermione/domain";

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

export interface EpicStatusCount {
  id: string;
  key: string;
  name: string;
  category: StatusCategory;
  count: number;
}

export interface EpicIssueLine {
  key: string;
  summary: string;
  type: Issue["type"];
  statusKey: string;
  statusName: string;
  priority: Priority;
  assigneeId: string | null;
  dueOn: string | null;
  overdue: boolean;
  blocked: boolean;
}

export interface EpicComment {
  issueKey: string;
  authorId: string;
  body: string;
  createdAt: string;
}

export interface EpicSummary {
  /** null for the "No epic" group. */
  id: string | null;
  key: string | null;
  summary: string;
  description: string;
  statusKey: string;
  statusName: string;
  done: boolean;
  priority: Priority | null;
  assigneeId: string | null;
  labels: string[];
  startOn: string | null;
  dueOn: string | null;
  /** Issues under it, not counting the epic itself or archived ones. */
  total: number;
  doneCount: number;
  started: number;
  notStarted: number;
  percent: number;
  byStatus: EpicStatusCount[];
  points: { total: number; done: number };
  overdue: number;
  blocked: number;
  unassigned: number;
  /** Open issues, most urgent first: overdue, then blocked, then by priority and due date. */
  open: EpicIssueLine[];
  /** The latest comments on the epic and anything under it, newest first. */
  comments: EpicComment[];
  /** When the epic or anything under it last changed. */
  updatedAt: string | null;
}

const PRIORITY_ORDER: Record<Priority, number> = { highest: 0, high: 1, medium: 2, low: 3, lowest: 4 };

/**
 * Every epic with what's under it, for the Epics page (AB-29), plus a last
 * "No epic" group for issues outside any epic when there are some.
 */
export function epicSummaries(workspace: Workspace, today: string, { comments = 3 }: { comments?: number } = {}): EpicSummary[] {
  const statuses = new Map(workspace.workflow.statuses.map((status) => [status.id, status]));
  const ordered = [...workspace.workflow.statuses].sort((a, b) => a.position - b.position);
  const byId = new Map(workspace.issues.map((issue) => [issue.id, issue]));
  const live = workspace.issues.filter((issue) => !issue.archived && !issue.triage);
  const isDone = (issue: Issue) => statuses.get(issue.statusId)?.category === "done";
  const isBlocked = (issue: Issue) => {
    if (isDone(issue)) return false;
    if (/blocked/i.test(statuses.get(issue.statusId)?.name ?? "") || issue.labels.some((label) => /^blocked$/i.test(label))) return true;
    return (issue.links ?? []).some((link) => {
      const other = byId.get(link.issueId);
      return link.type === "is_blocked_by" && other !== undefined && !other.archived && !isDone(other);
    });
  };
  const line = (issue: Issue): EpicIssueLine => {
    const status = statuses.get(issue.statusId);
    return {
      key: issue.key,
      summary: issue.summary,
      type: issue.type,
      statusKey: status?.key ?? "todo",
      statusName: status?.name ?? "To do",
      priority: issue.priority,
      assigneeId: issue.assigneeId,
      dueOn: issue.dueOn,
      overdue: Boolean(issue.dueOn && issue.dueOn < today && !isDone(issue)),
      blocked: isBlocked(issue),
    };
  };
  const urgency = (a: EpicIssueLine, b: EpicIssueLine) =>
    Number(b.overdue) - Number(a.overdue) ||
    Number(b.blocked) - Number(a.blocked) ||
    PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] ||
    (a.dueOn ?? "9999").localeCompare(b.dueOn ?? "9999") ||
    a.key.localeCompare(b.key, undefined, { numeric: true });

  const summarise = (epic: Issue | null, children: Issue[]): EpicSummary => {
    const status = epic ? statuses.get(epic.statusId) : undefined;
    const counts = new Map(ordered.map((item) => [item.id, 0]));
    for (const child of children) counts.set(child.statusId, (counts.get(child.statusId) ?? 0) + 1);
    const doneCount = children.filter(isDone).length;
    const started = children.filter((child) => statuses.get(child.statusId)?.category === "in_progress").length;
    const lines = children.map(line);
    const open = children.filter((child) => !isDone(child)).map(line).sort(urgency);
    const talk: EpicComment[] = [];
    for (const issue of epic ? [epic, ...children] : children) {
      for (const comment of issue.comments as Comment[]) talk.push({ issueKey: issue.key, authorId: comment.authorId, body: comment.body, createdAt: comment.createdAt });
    }
    talk.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const changed = [epic, ...children].filter((issue): issue is Issue => Boolean(issue)).map((issue) => issue.updatedAt);
    const childDue = children.map((child) => child.dueOn).filter((day): day is string => Boolean(day)).sort();
    return {
      id: epic?.id ?? null,
      key: epic?.key ?? null,
      summary: epic?.summary ?? "No epic",
      description: epic?.description ?? "",
      statusKey: status?.key ?? "todo",
      statusName: status?.name ?? "",
      done: epic ? isDone(epic) : false,
      priority: epic?.priority ?? null,
      assigneeId: epic?.assigneeId ?? null,
      labels: epic?.labels ?? [],
      startOn: epic?.startOn ?? null,
      dueOn: epic?.dueOn ?? childDue.at(-1) ?? null,
      total: children.length,
      doneCount,
      started,
      notStarted: children.length - doneCount - started,
      percent: children.length ? Math.round((doneCount / children.length) * 100) : 0,
      byStatus: ordered.map((item) => ({ id: item.id, key: item.key, name: item.name, category: item.category, count: counts.get(item.id) ?? 0 })),
      points: {
        total: children.reduce((sum, child) => sum + (child.storyPoints ?? 0), 0),
        done: children.filter(isDone).reduce((sum, child) => sum + (child.storyPoints ?? 0), 0),
      },
      overdue: lines.filter((item) => item.overdue).length,
      blocked: lines.filter((item) => item.blocked).length,
      unassigned: children.filter((child) => !child.assigneeId && !isDone(child)).length,
      open,
      comments: talk.slice(0, comments),
      updatedAt: changed.sort().at(-1) ?? null,
    };
  };

  const epics = live.filter((issue) => issue.type === "epic");
  const under = new Map<string, Issue[]>(epics.map((epic) => [epic.id, []]));
  const loose: Issue[] = [];
  for (const issue of live) {
    if (issue.type === "epic") continue;
    const epic = epicOf(issue, byId);
    if (epic && under.has(epic.id)) under.get(epic.id)!.push(issue);
    else loose.push(issue);
  }
  const rows = epics.map((epic) => summarise(epic, under.get(epic.id)!));
  rows.sort(
    (a, b) =>
      Number(a.done) - Number(b.done) ||
      PRIORITY_ORDER[a.priority ?? "medium"] - PRIORITY_ORDER[b.priority ?? "medium"] ||
      (a.key ?? "").localeCompare(b.key ?? "", undefined, { numeric: true }),
  );
  if (loose.length) rows.push(summarise(null, loose));
  return rows;
}

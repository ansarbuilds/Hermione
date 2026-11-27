import type { Workspace } from "@hermione/domain";
import { currentMember } from "./member";

export type ProjectSummary = {
  slug: string;
  name: string;
  key: string;
  icon: string | null;
  color: string | null;
  archived: boolean;
  open: number;
  done: number;
  overdue: number;
  mine: number;
  sprint: { name: string; done: number; total: number; endsOn: string } | null;
  nextRelease: { name: string; on: string | null } | null;
  updatedAt: string | null;
};

/** One line per project for the portfolio home (C29). */
export function projectSummary(workspace: Workspace, today: string): ProjectSummary {
  const category = new Map(workspace.workflow.statuses.map((status) => [status.id, status.category]));
  const live = workspace.issues.filter((issue) => !issue.archived && !issue.triage && issue.type !== "epic");
  const isDone = (statusId: string) => category.get(statusId) === "done";
  const me = currentMember(workspace)?.user.id ?? null;
  const sprint = workspace.sprint;
  const planned = sprint ? live.filter((issue) => issue.sprintId === sprint.id) : [];
  const points = (list: typeof planned) => list.reduce((sum, issue) => sum + (issue.storyPoints ?? 0), 0);
  const release = (workspace.releases ?? []).filter((item) => !item.released).sort((a, b) => (a.releaseOn ?? "9999").localeCompare(b.releaseOn ?? "9999"))[0];
  const updated = workspace.issues.reduce<string | null>((latest, issue) => (!latest || issue.updatedAt > latest ? issue.updatedAt : latest), null);
  return {
    slug: workspace.slug,
    name: workspace.project.name,
    key: workspace.project.key,
    icon: workspace.project.icon ?? null,
    color: workspace.project.color ?? null,
    archived: Boolean(workspace.project.archived),
    open: live.filter((issue) => !isDone(issue.statusId)).length,
    done: live.filter((issue) => isDone(issue.statusId)).length,
    overdue: live.filter((issue) => issue.dueOn && issue.dueOn < today && !isDone(issue.statusId)).length,
    mine: me ? live.filter((issue) => issue.assigneeId === me && !isDone(issue.statusId)).length : 0,
    sprint: sprint ? { name: sprint.name, done: points(planned.filter((issue) => isDone(issue.statusId))), total: points(planned), endsOn: sprint.endsOn } : null,
    nextRelease: release ? { name: release.name, on: release.releaseOn } : null,
    updatedAt: updated,
  };
}

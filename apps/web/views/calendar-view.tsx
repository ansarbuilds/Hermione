import { localDay } from "@hermione/core";
import type { Workspace } from "@hermione/domain";
import { CalendarGrid } from "@/components/calendar-grid";
import { Icon } from "@/components/icons";

/** Issues by due date, a month at a time (C11). Shared by the Next.js page and the Vite app. */
export function CalendarView({ workspace }: { workspace: Workspace }) {
  const done = new Set(workspace.workflow.statuses.filter((status) => status.category === "done").map((status) => status.id));
  const items = workspace.issues
    .filter((issue) => issue.dueOn && !issue.archived && !issue.triage)
    .map((issue) => ({ key: issue.key, summary: issue.summary, type: issue.type, priority: issue.priority, dueOn: issue.dueOn!, done: done.has(issue.statusId), assignee: workspace.users.find((user) => user.id === issue.assigneeId)?.name ?? null }));
  const releases = (workspace.releases ?? []).filter((release) => release.releaseOn).map((release) => ({ name: release.name, on: release.releaseOn! }));
  const sprints = (workspace.sprints ?? []).map((sprint) => ({ name: sprint.name, ends: sprint.endsOn }));
  return (
    <section className="page">
      <header className="page-header">
        <div>
          <p className="eyebrow">
            <Icon name="calendar" size={13} />
            {workspace.project.name}
          </p>
          <h1>Calendar</h1>
          <p className="lede">Everything with a due date, plus release days and sprint ends. Undated work stays in the backlog.</p>
        </div>
      </header>
      <CalendarGrid slug={workspace.slug} today={localDay()} items={items} releases={releases} sprints={sprints} />
    </section>
  );
}

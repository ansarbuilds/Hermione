import { can } from "@hermione/domain";
import { Icon } from "@/components/icons";
import { Roadmap } from "@/components/roadmap";
import { epicOf } from "@/lib/epics";
import { currentMember, dependencyWarnings, epicDependencies } from "@hermione/core";
import type { Workspace } from "@hermione/domain";

/** Shared by the Next.js page and the Vite app. */
export function RoadmapView({ workspace }: { workspace: Workspace }) {
  const me = currentMember(workspace);
  const statuses = new Map(workspace.workflow.statuses.map((status) => [status.id, status]));
  const byId = new Map(workspace.issues.map((issue) => [issue.id, issue]));
  const epics = workspace.issues.filter((issue) => issue.type === "epic" && !issue.archived);
  const waits = epicDependencies(workspace);

  return (
    <section className="page">
      <header className="page-header">
        <div>
          <p className="eyebrow">
            <Icon name="calendar" size={13} />
            Planning
          </p>
          <h1>Roadmap</h1>
          <p className="lede">Epics over time. Drag a bar to move it, or its ends to change when it starts and finishes. The fill shows how many child issues are done; arrows show what waits on what.</p>
        </div>
      </header>
      <Roadmap
        slug={workspace.slug}
        editable={Boolean(me && can(me.membership, "issue.edit"))}
        items={epics.map((epic) => {
          const children = workspace.issues.filter((issue) => !issue.archived && issue.id !== epic.id && epicOf(issue, byId)?.id === epic.id);
          const start = epic.startOn ?? epic.createdAt.slice(0, 10);
          const fallbackEnd = new Date(Date.parse(`${start}T00:00:00Z`) + 27 * 86400000).toISOString().slice(0, 10);
          return {
            id: epic.id,
            key: epic.key,
            summary: epic.summary,
            startOn: start,
            endOn: epic.dueOn && epic.dueOn >= start ? epic.dueOn : fallbackEnd,
            guessed: !epic.startOn || !epic.dueOn,
            done: children.filter((issue) => statuses.get(issue.statusId)?.category === "done").length,
            total: children.length,
            statusKey: statuses.get(epic.statusId)?.key ?? "todo",
            waitsOn: [...(waits.get(epic.id) ?? [])],
          };
        })}
      />
    </section>
  );
}

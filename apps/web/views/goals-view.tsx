import { currentMember, goalProgress, localDay, quarterOf } from "@hermione/core";
import { can, type Workspace } from "@hermione/domain";
import { Goals } from "@/components/goals";
import { Icon } from "@/components/icons";

/** Goals (C28). Shared by the Next.js page and the Vite app. */
export function GoalsView({ workspace }: { workspace: Workspace }) {
  const me = currentMember(workspace);
  const current = quarterOf(localDay());
  const [year, q] = [Number(current.slice(0, 4)), Number(current.slice(6))];
  const quarters = [-1, 0, 1, 2, 3].map((shift) => {
    const index = year * 4 + (q - 1) + shift;
    return `${Math.floor(index / 4)}-Q${(index % 4) + 1}`;
  });
  const goals = (workspace.goals ?? []).map((goal) => {
    const progress = goalProgress(workspace, goal.id);
    return {
      id: goal.id,
      title: goal.title,
      quarter: goal.quarter,
      description: goal.description ?? "",
      percent: progress.percent,
      done: progress.done,
      total: progress.total,
      epics: progress.epics.map((item) => ({ id: item.epic.id, key: item.epic.key, summary: item.epic.summary, done: item.done, total: item.total })),
    };
  });
  const freeEpics = workspace.issues.filter((issue) => issue.type === "epic" && !issue.archived && !issue.goalId).map((issue) => ({ id: issue.id, key: issue.key, summary: issue.summary }));
  return (
    <section className="page">
      <header className="page-header">
        <div>
          <p className="eyebrow">
            <Icon name="target" size={13} />
            Planning
          </p>
          <h1>Goals</h1>
          <p className="lede">What each quarter is for. Link epics to a goal and its progress fills in as their issues get done.</p>
        </div>
      </header>
      <Goals slug={workspace.slug} goals={goals} freeEpics={freeEpics} quarters={quarters} current={current} editable={Boolean(me && can(me.membership, "project.manage"))} />
    </section>
  );
}

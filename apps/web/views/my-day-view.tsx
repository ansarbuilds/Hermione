import { currentMember, localDay, todayFor } from "@hermione/core";
import type { Workspace } from "@hermione/domain";
import { Icon } from "@/components/icons";
import { MyDay, type MyDayIssue } from "@/components/my-day";

/** My day (C14). Shared by the Next.js page and the Vite app. */
export function MyDayView({ workspace }: { workspace: Workspace }) {
  const me = currentMember(workspace);
  const today = localDay();
  const statuses = new Map(workspace.workflow.statuses.map((status) => [status.id, status]));
  const doneStatus = [...workspace.workflow.statuses].sort((a, b) => a.position - b.position).find((status) => status.category === "done") ?? null;
  const suggested = todayFor(workspace, me?.user.id ?? null, today, 50).filter((item) => item.why);
  const why = new Map(suggested.map((item) => [item.issue.key, item.why]));
  const issues: MyDayIssue[] = workspace.issues
    .filter((issue) => me && issue.assigneeId === me.user.id && !issue.archived && !issue.triage && issue.type !== "epic")
    .map((issue) => ({
      id: issue.id,
      key: issue.key,
      summary: issue.summary,
      type: issue.type,
      priority: issue.priority,
      status: statuses.get(issue.statusId)?.name ?? "",
      done: statuses.get(issue.statusId)?.category === "done",
      why: why.get(issue.key) ?? "",
    }));
  const date = new Date(`${today}T12:00:00`).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
  return (
    <section className="page">
      <header className="page-header">
        <div>
          <p className="eyebrow">
            <Icon name="sun" size={13} />
            {date}
          </p>
          <h1>My day</h1>
          <p className="lede">Pick what you'll do today and work down the list. It starts fresh tomorrow.</p>
        </div>
      </header>
      <MyDay slug={workspace.slug} today={today} issues={issues} suggested={suggested.map((item) => item.issue.key)} doneStatusId={doneStatus?.id ?? null} />
    </section>
  );
}

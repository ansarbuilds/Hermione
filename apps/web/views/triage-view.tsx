import { currentMember, triageQueue } from "@hermione/core";
import type { Workspace } from "@hermione/domain";
import { Icon } from "@/components/icons";
import { TriageList } from "@/components/triage-list";

/** Shared by the Next.js page and the Vite app (C1). */
export function TriageView({ workspace }: { workspace: Workspace }) {
  const queue = triageQueue(workspace);
  const snoozed = workspace.issues.filter((issue) => issue.triage && !issue.archived && issue.snoozedUntil && !queue.includes(issue)).length;
  const name = (id: string | null) => (id ? (workspace.users.find((user) => user.id === id)?.name ?? null) : null);
  return (
    <section className="page">
      <header className="page-header">
        <div>
          <p className="eyebrow">
            <Icon name="layers" size={13} />
            Triage
          </p>
          <h1>{queue.length ? `${queue.length} to sort` : "Nothing to sort"}</h1>
          <p className="lede">
            Issues you capture from ⌘K land here first, so the backlog stays clean. Accept, take, snooze or decline each with one key.
            {snoozed ? ` ${snoozed} snoozed.` : ""}
          </p>
        </div>
      </header>
      <TriageList
        slug={workspace.slug}
        on={Boolean(workspace.project.triage)}
        meId={currentMember(workspace)?.user.id ?? null}
        items={queue.map((issue) => ({ id: issue.id, key: issue.key, summary: issue.summary, type: issue.type, priority: issue.priority, assignee: name(issue.assigneeId), reporter: name(issue.reporterId), createdAt: issue.createdAt, labels: issue.labels }))}
      />
    </section>
  );
}

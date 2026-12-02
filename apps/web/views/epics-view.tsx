import { epicSummaries, localDay } from "@hermione/core";
import type { Workspace } from "@hermione/domain";
import Link from "next/link";
import { EpicList } from "@/components/epic-list";
import { EmptyArt } from "@/components/illustrations";
import { Icon } from "@/components/icons";

/** Every epic in the project with what's under it (AB-29). Shared by the Next.js page and the Vite app. */
export function EpicsView({ workspace }: { workspace: Workspace }) {
  const base = `/w/${workspace.slug}`;
  const rows = epicSummaries(workspace, localDay());
  const epics = rows.filter((row) => row.id);
  const active = epics.filter((row) => !row.done);
  const total = epics.reduce((sum, row) => sum + row.total, 0);
  const done = epics.reduce((sum, row) => sum + row.doneCount, 0);
  const overdue = epics.reduce((sum, row) => sum + row.overdue, 0);
  const people = Object.fromEntries(workspace.users.map((user) => [user.id, user.name]));

  return (
    <section className="page epics-page">
      <header className="page-header">
        <div>
          <p className="eyebrow">
            <Icon name="epic" size={13} />
            {active.length} active of {epics.length}
          </p>
          <h1>Epics</h1>
          <p className="lede">
            {epics.length
              ? `${total} issues across them, ${done} done${overdue ? ` and ${overdue} overdue` : ""}. Open one to see where it stands.`
              : "Epics group the issues for one product or goal, like a project inside this board."}
          </p>
        </div>
        <Link href={`${base}/issues/new?type=epic`} className="button">
          <Icon name="plus" size={15} />
          New epic
        </Link>
      </header>
      {epics.length ? (
        <EpicList base={base} rows={rows} people={people} />
      ) : (
        <div className="empty-state">
          <EmptyArt kind="roadmap" />
          <p>No epics yet. Make one for each product or big piece of work, then set it as the parent of its issues.</p>
        </div>
      )}
    </section>
  );
}

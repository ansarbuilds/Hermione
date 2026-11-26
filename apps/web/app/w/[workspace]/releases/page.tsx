import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { can } from "@hermione/domain";
import { Icon } from "@/components/icons";
import { Releases } from "@/components/releases";
import { currentMember, getWorkspace } from "@/lib/workspace";

export const metadata: Metadata = { title: "Releases" };

export default async function ReleasesPage({ params }: { params: Promise<{ workspace: string }> }) {
  const { workspace: slug } = await params;
  const result = await getWorkspace(slug);
  if (!result) notFound();
  const { workspace } = result;
  const me = currentMember(workspace);
  const statuses = new Map(workspace.workflow.statuses.map((status) => [status.id, status]));
  const releases = [...(workspace.releases ?? [])].sort((a, b) => Number(a.released) - Number(b.released) || (a.releaseOn ?? "9999").localeCompare(b.releaseOn ?? "9999"));

  return (
    <section className="page">
      <header className="page-header">
        <div>
          <p className="eyebrow">
            <Icon name="flag" size={13} />
            Planning
          </p>
          <h1>Releases</h1>
          <p className="lede">What ships together, and how close each release is.</p>
        </div>
      </header>
      <Releases
        slug={workspace.slug}
        canManage={Boolean(me && can(me.membership, "project.manage"))}
        releases={releases.map((release) => ({
          ...release,
          issues: workspace.issues
            .filter((issue) => issue.releaseId === release.id && !issue.archived)
            .map((issue) => {
              const status = statuses.get(issue.statusId);
              return { id: issue.id, key: issue.key, summary: issue.summary, type: issue.type, done: status?.category === "done", statusKey: status?.key ?? "todo", statusName: status?.name ?? "" };
            }),
        }))}
      />
    </section>
  );
}

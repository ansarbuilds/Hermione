import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { demoWorkspace, labelColor } from "@hermione/domain";
import { Icon } from "@/components/icons";
import { YouSettings, DataSettings, FieldSettings, LabelSettings, PeopleSettings, ProjectSettings, WorkflowSettings } from "@/components/settings";
import { dataDir, listBackups, readAssistantConfig, readProfile } from "@/lib/local-store";
import { AssistantSettings } from "@/components/assistant-settings";
import { PlanSettings } from "@/components/plan-settings";
import { planStatus } from "@/app/plan-actions";
import { modelCatalog, modelState } from "@/lib/models";
import { currentMember, getWorkspace } from "@/lib/workspace";

export const metadata: Metadata = { title: "Settings" };

const roleName = (orgRole: string, projectRole?: string) =>
  orgRole === "owner" ? "Owner" : orgRole === "admin" ? "Admin" : projectRole === "viewer" ? "Viewer" : "Contributor";

export default async function SettingsPage({ params }: { params: Promise<{ workspace: string }> }) {
  const { workspace: slug } = await params;
  const result = await getWorkspace(slug);
  if (!result) notFound();
  const { workspace } = result;
  const me = currentMember(workspace);
  const plan = await planStatus();
  const labelNames = [...new Map(workspace.issues.flatMap((issue) => issue.labels).map((name) => [name.toLowerCase(), name])).values()];
  for (const meta of workspace.labels ?? []) if (!labelNames.some((name) => name.toLowerCase() === meta.name.toLowerCase())) labelNames.push(meta.name);

  return (
    <section className="page settings">
      <header className="page-header">
        <div>
          <p className="eyebrow">
            <Icon name="palette" size={13} />
            {workspace.project.name}
          </p>
          <h1>Settings</h1>
          <p className="lede">The project, its workflow, the people in it, and the file it lives in.</p>
        </div>
      </header>
      <nav className="settings-nav" aria-label="Settings sections">
        {[["you", "You"], ["plan", "Plan"], ["assistant", "Assistant"], ["project", "Project"], ["workflow", "Workflow"], ["people", "People"], ["labels", "Labels"], ["fields", "Custom fields"], ["data", "Your data"]].map(([id, label]) => (
          <a key={id} href={`#${id}`} className="chip">{label}</a>
        ))}
      </nav>
      <YouSettings profile={await readProfile()} />
      <PlanSettings status={plan} />
      <AssistantSettings initial={await readAssistantConfig()} features={plan.features} model={await modelState(modelCatalog[0].id)} />
      <ProjectSettings slug={workspace.slug} name={workspace.project.name} description={workspace.project.description} projectKey={workspace.project.key} />
      <WorkflowSettings
        slug={workspace.slug}
        statuses={[...workspace.workflow.statuses].sort((a, b) => a.position - b.position).map((status) => ({ ...status, count: workspace.issues.filter((issue) => issue.statusId === status.id).length }))}
      />
      <PeopleSettings
        slug={workspace.slug}
        meId={me?.user.id ?? null}
        people={workspace.users.map((user) => {
          const membership = workspace.memberships.find((item) => item.userId === user.id);
          return { ...user, role: roleName(membership?.orgRole ?? "member", membership?.projectRole), assigned: workspace.issues.filter((issue) => issue.assigneeId === user.id && !issue.archived).length };
        })}
      />
      <LabelSettings
        slug={workspace.slug}
        labels={labelNames
          .sort((a, b) => a.localeCompare(b))
          .map((name) => ({ name, color: labelColor(name, workspace), count: workspace.issues.filter((issue) => issue.labels.some((label) => label.toLowerCase() === name.toLowerCase())).length }))}
      />
      <FieldSettings slug={workspace.slug} fields={workspace.customFields ?? []} />
      <DataSettings
        slug={workspace.slug}
        dataDir={dataDir}
        isSample={workspace.slug === demoWorkspace.slug}
        desktop={Boolean(process.env.HERMIONE_CONFIG_DIR)}
        backups={await listBackups()}
      />
    </section>
  );
}

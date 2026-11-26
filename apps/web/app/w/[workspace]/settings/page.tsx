import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { demoWorkspace, labelColor } from "@hermione/domain";
import { Icon } from "@/components/icons";
import { YouSettings, DataSettings, FieldSettings, LabelSettings, PeopleSettings, ProjectSettings, WorkflowSettings } from "@/components/settings";
import { dataDir, listBackups, readAssistantConfig, readProfile } from "@/lib/local-store";
import { AssistantSettings } from "@/components/assistant-settings";
import { PlanSettings } from "@/components/plan-settings";
import { planStatus } from "@/app/plan-actions";
import { modelsView } from "@/lib/models";
import { currentMember, getWorkspace } from "@/lib/workspace";
import { AboutSettings, PrivacySettings } from "@/components/about-settings";
import type { IconName } from "@/components/icons";

const groups: { title: string; items: { id: string; label: string; icon: IconName }[] }[] = [
  { title: "Account", items: [{ id: "you", label: "You", icon: "user" }, { id: "plan", label: "Plan", icon: "sparkles" }, { id: "assistant", label: "Assistant", icon: "zap" }] },
  {
    title: "Project",
    items: [
      { id: "project", label: "Project", icon: "folder" },
      { id: "workflow", label: "Workflow", icon: "board" },
      { id: "people", label: "People", icon: "users" },
      { id: "labels", label: "Labels", icon: "hash" },
      { id: "fields", label: "Custom fields", icon: "layers" },
    ],
  },
  { title: "This Mac", items: [{ id: "data", label: "Your data", icon: "hard-drive" }, { id: "privacy", label: "Privacy", icon: "shield" }, { id: "about", label: "About", icon: "book" }] },
];
const sectionIds = groups.flatMap((group) => group.items.map((item) => item.id));

export const metadata: Metadata = { title: "Settings" };

const roleName = (orgRole: string, projectRole?: string) =>
  orgRole === "owner" ? "Owner" : orgRole === "admin" ? "Admin" : projectRole === "viewer" ? "Viewer" : "Contributor";

export default async function SettingsPage({ params, searchParams }: { params: Promise<{ workspace: string }>; searchParams: Promise<{ section?: string }> }) {
  const { workspace: slug } = await params;
  const requested = (await searchParams).section ?? "you";
  const section = sectionIds.includes(requested) ? requested : "you";
  const result = await getWorkspace(slug);
  if (!result) notFound();
  const { workspace } = result;
  const me = currentMember(workspace);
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
          <p className="lede">You and your plan, this project, and how Hermione runs on this Mac.</p>
        </div>
      </header>
      <div className="settings-layout">
        <nav className="settings-menu" aria-label="Settings sections">
          {groups.map((group) => (
            <div key={group.title} className="settings-menu-group">
              <p className="settings-menu-title">{group.title}</p>
              {group.items.map((item) => (
                <Link key={item.id} href={`/w/${workspace.slug}/settings?section=${item.id}`} aria-current={item.id === section ? "page" : undefined} scroll={false}>
                  <Icon name={item.icon} size={15} />
                  {item.label}
                </Link>
              ))}
            </div>
          ))}
        </nav>
        <div className="settings-content">
          {section === "you" ? <YouSettings profile={await readProfile()} /> : null}
          {section === "plan" ? <PlanSettings status={await planStatus()} /> : null}
          {section === "assistant" ? <AssistantSettings initial={await readAssistantConfig()} features={(await planStatus()).features} models={await modelsView()} /> : null}
          {section === "project" ? <ProjectSettings slug={workspace.slug} name={workspace.project.name} description={workspace.project.description} projectKey={workspace.project.key} /> : null}
          {section === "workflow" ? (
            <WorkflowSettings
              slug={workspace.slug}
              statuses={[...workspace.workflow.statuses].sort((a, b) => a.position - b.position).map((status) => ({ ...status, count: workspace.issues.filter((issue) => issue.statusId === status.id).length }))}
            />
          ) : null}
          {section === "people" ? (
            <PeopleSettings
              slug={workspace.slug}
              meId={me?.user.id ?? null}
              people={workspace.users.map((user) => {
                const membership = workspace.memberships.find((item) => item.userId === user.id);
                return { ...user, role: roleName(membership?.orgRole ?? "member", membership?.projectRole), assigned: workspace.issues.filter((issue) => issue.assigneeId === user.id && !issue.archived).length };
              })}
            />
          ) : null}
          {section === "labels" ? (
            <LabelSettings
              slug={workspace.slug}
              labels={labelNames
                .sort((a, b) => a.localeCompare(b))
                .map((name) => ({ name, color: labelColor(name, workspace), count: workspace.issues.filter((issue) => issue.labels.some((label) => label.toLowerCase() === name.toLowerCase())).length }))}
            />
          ) : null}
          {section === "fields" ? <FieldSettings slug={workspace.slug} fields={workspace.customFields ?? []} /> : null}
          {section === "data" ? (
            <DataSettings slug={workspace.slug} dataDir={dataDir} isSample={workspace.slug === demoWorkspace.slug} desktop={Boolean(process.env.HERMIONE_CONFIG_DIR)} backups={await listBackups()} />
          ) : null}
          {section === "privacy" ? <PrivacySettings /> : null}
          {section === "about" ? <AboutSettings dataDir={dataDir} /> : null}
        </div>
      </div>
    </section>
  );
}

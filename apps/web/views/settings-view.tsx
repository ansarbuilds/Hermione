import Link from "next/link";
import { demoWorkspace, labelColor } from "@hermione/domain";
import { Icon } from "@/components/icons";
import { YouSettings, DataSettings, FieldSettings, RecurringSettings, TrashSettings,
  LabelSettings, PeopleSettings, ProjectSettings, WorkflowSettings } from "@/components/settings";
import type { AssistantConfig, Profile } from "@hermione/core";
import type { ModelsView } from "@/lib/models";
import type { PlanStatus } from "@/lib/plans";
import { AssistantSettings } from "@/components/assistant-settings";
import { PlanSettings } from "@/components/plan-settings";
import { currentMember, daysLeft } from "@hermione/core";
import { AutomationSettings } from "@/components/automation-settings";
import { AboutSettings, PrivacySettings } from "@/components/about-settings";
import { SyncSettings } from "@/components/sync";
import { KeyboardSettings } from "@/components/keyboard-settings";
import { AppearanceSettings } from "@/components/appearance";
import { DigestSettings } from "@/components/digest";
import { digestText } from "@/lib/digest";
import type { IconName } from "@/components/icons";

const groups: { title: string; items: { id: string; label: string; icon: IconName }[] }[] = [
  { title: "Account", items: [{ id: "you", label: "You", icon: "user" }, { id: "appearance", label: "Appearance", icon: "palette" }, { id: "plan", label: "Plan", icon: "sparkles" }, { id: "assistant", label: "Assistant", icon: "zap" }, { id: "keyboard", label: "Keyboard", icon: "command" }] },
  {
    title: "Project",
    items: [
      { id: "project", label: "Project", icon: "folder" },
      { id: "workflow", label: "Workflow", icon: "board" },
      { id: "people", label: "People", icon: "users" },
      { id: "labels", label: "Labels", icon: "hash" },
      { id: "fields", label: "Custom fields", icon: "layers" },
      { id: "recurring", label: "Recurring", icon: "history" },
      { id: "automations", label: "Automations", icon: "zap" },
      { id: "trash", label: "Trash", icon: "folder" },
    ],
  },
  { title: "This Mac", items: [{ id: "data", label: "Your data", icon: "hard-drive" }, { id: "sync", label: "Sync", icon: "cloud" }, { id: "privacy", label: "Privacy", icon: "shield" }, { id: "about", label: "About", icon: "book" }] },
];
export const sectionIds = groups.flatMap((group) => group.items.map((item) => item.id));


const roleName = (orgRole: string, projectRole?: string) =>
  orgRole === "owner" ? "Owner" : orgRole === "admin" ? "Admin" : projectRole === "viewer" ? "Viewer" : "Contributor";
import type { Workspace } from "@hermione/domain";

/** What a settings section needs beyond the workspace. The page loads only the parts its section shows. */
export type SettingsData = {
  profile?: Profile | null;
  /** Null where licences aren't available yet (the new app). */
  plan?: PlanStatus | null;
  assistant?: { config: AssistantConfig; models: ModelsView } | null;
  backups?: { name: string; size: number }[];
  dataDir: string;
  desktop: boolean;
  /** The app version, and the bundled model runtime's; null when running from source. */
  version: string | null;
  llama: string | null;
};

function NotHereYet() {
  return <p className="muted">This part of Hermione isn't in the new app yet.</p>;
}

/** Shared by the Next.js page and the Vite app. */
export function SettingsView({ workspace, section, data }: { workspace: Workspace; section: string; data: SettingsData }) {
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
          {section === "you" ? <YouSettings profile={data.profile ?? null} /> : null}
          {section === "you" ? (
            <section className="settings-section" id="digest" aria-labelledby="digest-title">
              <div className="settings-intro">
                <h2 id="digest-title">Daily digest</h2>
                <p className="muted">Off unless you turn it on. Once a day, a notification with what's due, what's late and what's waiting in your inbox.</p>
              </div>
              <div className="settings-body">
                <DigestSettings preview={digestText(workspace)} />
              </div>
            </section>
          ) : null}
          {section === "appearance" ? (
            <section className="settings-section" id="appearance" aria-labelledby="appearance-title">
              <div className="settings-intro">
                <h2 id="appearance-title">Appearance</h2>
                <p className="muted">How Hermione looks on this Mac: a theme, your own colour and type, and a picture behind it all. Make one and share it as a file.</p>
              </div>
              <div className="settings-body">
                <AppearanceSettings />
              </div>
            </section>
          ) : null}
          {section === "keyboard" ? (
            <section className="settings-section" id="keyboard" aria-labelledby="keyboard-title">
              <div className="settings-intro">
                <h2 id="keyboard-title">Keyboard</h2>
                <p className="muted">Single keys and two-key chords, like G then B for the board. Changes stay on this device. The ⌘ shortcuts are fixed.</p>
              </div>
              <div className="settings-body">
                <KeyboardSettings />
              </div>
            </section>
          ) : null}
          {section === "plan" ? data.plan ? <PlanSettings status={data.plan} /> : <NotHereYet /> : null}
          {section === "assistant" ? data.assistant && data.plan ? <AssistantSettings initial={data.assistant.config} features={data.plan.features} models={data.assistant.models} /> : <NotHereYet /> : null}
          {section === "project" ? <ProjectSettings slug={workspace.slug} name={workspace.project.name} description={workspace.project.description} projectKey={workspace.project.key} icon={workspace.project.icon} color={workspace.project.color} archived={workspace.project.archived} /> : null}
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
          {section === "recurring" ? <RecurringSettings slug={workspace.slug} rules={workspace.recurring ?? []} users={workspace.users.map((user) => ({ id: user.id, name: user.name }))} /> : null}
          {section === "automations" ? (
            <AutomationSettings
              slug={workspace.slug}
              rules={workspace.automations ?? []}
              statuses={[...workspace.workflow.statuses].sort((a, b) => a.position - b.position).map((status) => ({ value: status.id, label: status.name }))}
              users={workspace.users.map((user) => ({ value: user.id, label: user.name }))}
              labels={[...new Set(workspace.issues.flatMap((issue) => issue.labels))].sort()}
            />
          ) : null}
          {section === "trash" ? (
            <TrashSettings
              slug={workspace.slug}
              items={[...(workspace.trash ?? [])]
                .sort((a, b) => b.deletedAt.localeCompare(a.deletedAt))
                .map((item) => ({
                  id: item.id,
                  kind: item.kind,
                  label: item.issue?.summary ?? item.page?.title ?? "Untitled",
                  key: item.issue?.key,
                  deletedBy: workspace.users.find((user) => user.id === item.deletedBy)?.name ?? "someone",
                  deletedAt: item.deletedAt,
                  daysLeft: daysLeft(item),
                }))}
            />
          ) : null}
          {section === "data" ? (
            <DataSettings slug={workspace.slug} dataDir={data.dataDir} isSample={workspace.slug === demoWorkspace.slug} desktop={data.desktop} backups={data.backups ?? []} />
          ) : null}
          {section === "sync" ? <SyncSettings /> : null}
          {section === "privacy" ? <PrivacySettings /> : null}
          {section === "about" ? <AboutSettings dataDir={data.dataDir} version={data.version} llama={data.llama} /> : null}
        </div>
      </div>
    </section>
  );
}

import type { Workspace } from "@hermione/domain";
import { listWorkspaces, readProfile, readRevision } from "@/lib/local-store";
import { AppShellView } from "@/views/app-shell-view";
import { LogoGlyph } from "./logo";

export async function AppShell({ workspace, children }: { workspace: Workspace; children: React.ReactNode }) {
  const [workspaces, revision, profile] = await Promise.all([listWorkspaces(), readRevision(), readProfile()]);
  return (
    <AppShellView
      workspace={workspace}
      workspaces={workspaces}
      revision={revision}
      role={profile?.role ?? ""}
      version={process.env.HERMIONE_VERSION ?? null}
    >
      {children}
    </AppShellView>
  );
}

export { LogoGlyph };

import { useEffect } from "react";
import { currentMember, localDay } from "@hermione/core";
import { isIosTauri, tauriCommands } from "@hermione/core/tauri";
import type { IssueType } from "@hermione/domain";
import { sprintStats } from "@/lib/sprint";
import { toast } from "@/components/toaster";
import { commit } from "./commit";
import { lastOpenedWorkspace, listWorkspaces, loadWorkspace, subscribeData } from "./data";

/**
 * Syncs iPad & iPhone system extensions with the live Hermione store:
 * - F5 / F7: Drains items captured via Share Sheet or Siri/Shortcuts into Triage
 * - F6: Publishes Due Today & Sprint Progress snapshots to WidgetKit
 */
export function useIosExtensions() {
  useEffect(() => {
    if (!isIosTauri()) return;

    let busy = false;

    const resolveTargetSlug = async () => {
      const last = await lastOpenedWorkspace();
      if (last) return last;
      const all = await listWorkspaces();
      return all.find((w) => !w.archived)?.slug ?? null;
    };

    const drainSharedInbox = async () => {
      if (busy) return;
      busy = true;
      try {
        const items = await tauriCommands.iosDrainSharedInbox();
        if (!items.length) return;
        const slug = await resolveTargetSlug();
        if (!slug) return;
        const workspace = await loadWorkspace(slug);
        if (!workspace) return;
        const me = currentMember(workspace);

        let added = 0;
        for (const item of items) {
          const type: IssueType = item.kind === "bug" || item.kind === "story" ? item.kind : "task";
          const descParts: string[] = [];
          if (item.url) descParts.push(item.url);
          if (item.notes) descParts.push(item.notes);
          await commit(slug, {
            type: "issue.create",
            fields: {
              summary: item.summary.slice(0, 255) || "Shared item",
              description: descParts.join("\n\n"),
              type,
              assigneeId: me?.user.id ?? null,
            },
            placement: "top",
            via: "quick capture",
          });
          added += 1;
        }
        if (added > 0) {
          toast({
            message: added === 1 ? "Added 1 shared item to Hermione." : `Added ${added} shared items to Hermione.`,
            tone: "success",
          });
        }
      } catch {
        // Ignore transient startup races before profile/workspace creation.
      } finally {
        busy = false;
      }
    };

    const pushWidgetSnapshot = async () => {
      try {
        const slug = await resolveTargetSlug();
        if (!slug) return;
        const workspace = await loadWorkspace(slug);
        if (!workspace) return;
        const today = localDay();
        const doneStatusIds = new Set(
          workspace.workflow.statuses.filter((s) => s.category === "done").map((s) => s.id),
        );
        const dueIssues = workspace.issues.filter(
          (issue) => !issue.archived && !doneStatusIds.has(issue.statusId) && issue.dueOn && issue.dueOn <= today,
        );
        const overdueCount = dueIssues.filter((issue) => issue.dueOn! < today).length;
        const dueTodayCount = dueIssues.length - overdueCount;
        const stats = sprintStats(workspace);

        await tauriCommands.iosUpdateWidgets({
          projectName: workspace.project.name,
          dueTodayCount,
          overdueCount,
          dueItems: dueIssues.slice(0, 5).map((issue) => ({
            key: issue.key,
            summary: issue.summary,
            overdue: issue.dueOn! < today,
          })),
          sprintName: workspace.sprint?.name ?? null,
          sprintPercent: Math.round(stats.progress * 100),
          sprintDonePoints: stats.donePoints,
          sprintTotalPoints: stats.points,
          sprintDaysLeft: stats.daysLeft,
          updatedAt: new Date().toISOString(),
        });
      } catch {
        // Ignore when no workspace exists yet.
      }
    };

    void drainSharedInbox().then(pushWidgetSnapshot);

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void drainSharedInbox().then(pushWidgetSnapshot);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    const unsub = subscribeData(() => {
      void pushWidgetSnapshot();
    });
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      unsub();
    };
  }, []);
}

"use server";

import { revalidatePath } from "next/cache";
import { attempt } from "@/lib/attempt";
import { execute } from "@hermione/core/assistant";
import { assistantIO } from "@/lib/assistant";
import type { ToolCall } from "@hermione/core/assistant";
import { formatIssueKey } from "@hermione/domain";
import { readWorkspace, squashUndo } from "@/lib/local-store";

/**
 * One-click examples for empty screens. They go through the assistant's
 * executor, so they get the same permission checks and history as anything
 * else, and one Undo removes them.
 */
export async function addExamples(slug: string, kind: "issues" | "epic" | "pages") {
  return attempt(async () => {
    const workspace = await readWorkspace(slug);
    if (!workspace) throw new Error("This project no longer exists.");
    const next = Math.max(0, ...workspace.issues.map((issue) => issue.number)) + 1;
    const due = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

    let calls: ToolCall[];
    if (kind === "issues") {
      calls = [
        { tool: "create_issue", args: { summary: "Sign-in fails on Safari after a password reset", type: "bug", priority: "high", assignee: "me", labels: ["auth"], points: 3, due: due(3), description: "Steps:\n1. Reset your password\n2. Sign in on Safari\n\nExpected: you're signed in. Actual: the page reloads." } },
        { tool: "create_issue", args: { summary: "Let people export their data as CSV", type: "story", priority: "medium", labels: ["export"], points: 5 } },
        { tool: "create_issue", args: { summary: "Write the release checklist", type: "task", priority: "low", assignee: "me", points: 1 } },
        { tool: "create_issue", args: { summary: "Dark mode colours on the pricing table", type: "bug", priority: "medium", labels: ["design"], points: 2 } },
        { tool: "create_issue", args: { summary: "Speed up the search results page", type: "story", priority: "high", labels: ["performance"], points: 8 } },
      ];
    } else if (kind === "epic") {
      const epic = formatIssueKey(workspace.project.key, next);
      calls = [
        { tool: "create_issue", args: { summary: "Launch the mobile app", type: "epic", priority: "high", description: "Everything needed to ship version 1 on iPhone and iPad." } },
        { tool: "create_issue", args: { summary: "Design the mobile home screen", type: "story", parent: epic, points: 3 } },
        { tool: "create_issue", args: { summary: "Offline mode for the mobile app", type: "story", parent: epic, points: 8 } },
        { tool: "create_issue", args: { summary: "App Store screenshots and listing", type: "task", parent: epic, points: 2 } },
      ];
    } else {
      calls = [
        {
          tool: "create_page",
          args: {
            title: "How we work",
            body: "## Planning\n\nWe plan two-week sprints on Mondays. Anything urgent goes to the top of the backlog.\n\n## Reviews\n\n- Every change gets one review.\n- Small pull requests, merged the same day.\n\n## Releases\n\nWe ship on Thursdays. See the release checklist.",
          },
        },
        {
          tool: "create_page",
          args: {
            title: "Decision: store everything on the device",
            body: "## Context\n\nPeople want their work private and available offline.\n\n## Decision\n\nKeep all data on the device and sync it end-to-end encrypted.\n\n## Consequences\n\n- No server can read anyone's work.\n- Sync needs a recovery phrase.",
          },
        },
      ];
    }
    const result = await execute(assistantIO, slug, calls);
    await squashUndo(slug, result.changes);
    if (result.changes) revalidatePath(`/w/${slug}`, "layout");
    const failed = result.steps.find((step) => !step.ok);
    if (failed && result.changes === 0) throw new Error(failed.text);
    return result.changes;
  });
}

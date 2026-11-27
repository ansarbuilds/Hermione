import type { Automation, AutomationAction, AutomationTrigger, Issue, Workspace } from "@hermione/domain";
import { priorities } from "./format";
import { withChanges } from "./activity";
import { CoreError, type Ctx, invalid } from "./context";

/**
 * Automation rules (C27). After a change, each enabled rule looks at issues
 * that were just created or just moved, and does one thing to them. Rules
 * don't trigger each other, and a rule that can't apply (say, the workflow
 * needs an assignee first) is skipped for that issue without failing the
 * change that set it off.
 */

export type AutomationInput = { id?: string; name?: string; when: AutomationTrigger; then: AutomationAction; enabled?: boolean };

function validate(workspace: Workspace, input: AutomationInput) {
  const status = (id: string) => workspace.workflow.statuses.some((item) => item.id === id);
  if (input.when.on === "moved" && !status(input.when.statusId)) invalid("Pick the status that starts the rule.");
  if (input.when.on !== "moved" && input.when.on !== "created") invalid("Pick when the rule runs.");
  const then = input.then;
  if (then.do === "priority" && !priorities.includes(then.value)) invalid("Pick a priority.");
  if (then.do === "assign" && !workspace.users.some((user) => user.id === then.userId)) invalid("Pick a person.");
  if (then.do === "label" && !then.value.trim()) invalid("Name the label to add.");
  if (then.do === "status" && !status(then.statusId)) invalid("Pick a status to move to.");
  if (!["priority", "assign", "label", "status", "close_children", "current_sprint"].includes(then.do)) invalid("Pick what the rule does.");
}

export function describeAutomation(workspace: Workspace, rule: Pick<Automation, "when" | "then">): string {
  const status = (id: string) => workspace.workflow.statuses.find((item) => item.id === id)?.name ?? "a status";
  const when =
    rule.when.on === "moved"
      ? `When an issue moves to ${status(rule.when.statusId)}`
      : `When ${rule.when.type ? `a ${rule.when.type}` : "an issue"} is created${rule.when.label ? ` with the label ${rule.when.label}` : ""}`;
  const t = rule.then;
  const then =
    t.do === "priority"
      ? `set priority to ${t.value}`
      : t.do === "assign"
        ? `assign it to ${workspace.users.find((user) => user.id === t.userId)?.name ?? "someone"}`
        : t.do === "label"
          ? `add the label ${t.value}`
          : t.do === "status"
            ? `move it to ${status(t.statusId)}`
            : t.do === "close_children"
              ? "close its child issues"
              : "put it in the current sprint";
  return `${when}, ${then}.`;
}

export function saveAutomation(workspace: Workspace, input: AutomationInput, ctx: Ctx): string {
  validate(workspace, input);
  const list = workspace.automations ?? [];
  const then: AutomationAction = input.then.do === "label" ? { do: "label", value: input.then.value.trim().slice(0, 40) } : input.then;
  const name = (input.name ?? "").trim().slice(0, 80) || describeAutomation(workspace, { when: input.when, then });
  if (input.id) {
    const rule = list.find((item) => item.id === input.id);
    if (!rule) throw new CoreError("That rule no longer exists.", "not_found");
    Object.assign(rule, { name, when: input.when, then, enabled: input.enabled ?? rule.enabled });
    return rule.id;
  }
  const rule: Automation = { id: ctx.id(), name, when: input.when, then, enabled: input.enabled ?? true };
  workspace.automations = [...list, rule];
  return rule.id;
}

export function deleteAutomation(workspace: Workspace, id: string) {
  workspace.automations = (workspace.automations ?? []).filter((rule) => rule.id !== id);
}

/** What each issue's status was before a change, so moves can be spotted after it. */
export const statusSnapshot = (workspace: Workspace) => new Map(workspace.issues.map((issue) => [issue.id, issue.statusId]));

export function runAutomations(workspace: Workspace, before: Map<string, string>, ctx: Ctx): number {
  const rules = (workspace.automations ?? []).filter((rule) => rule.enabled);
  if (!rules.length) return 0;
  let applied = 0;
  const created = workspace.issues.filter((issue) => !before.has(issue.id));
  const moved = workspace.issues.filter((issue) => before.has(issue.id) && before.get(issue.id) !== issue.statusId);
  const update = (issue: Issue, patch: Partial<Issue>, rule: Automation) => {
    const index = workspace.issues.findIndex((item) => item.id === issue.id);
    if (index < 0) return;
    const current = workspace.issues[index]!;
    try {
      workspace.issues[index] = withChanges(workspace, current, { ...current, ...patch }, ctx, `automation: ${rule.name}`);
      applied += 1;
    } catch (error) {
      if (!(error instanceof CoreError)) throw error;
    }
  };
  for (const rule of rules) {
    const when = rule.when;
    const hits =
      when.on === "created"
        ? created.filter((issue) => (!when.type || issue.type === when.type) && (!when.label || issue.labels.some((label) => label.toLowerCase() === when.label!.toLowerCase())))
        : moved.filter((issue) => workspace.issues.find((item) => item.id === issue.id)?.statusId === when.statusId);
    for (const hit of hits) {
      const issue = workspace.issues.find((item) => item.id === hit.id);
      if (!issue) continue;
      const then = rule.then;
      switch (then.do) {
        case "priority":
          if (issue.priority !== then.value) update(issue, { priority: then.value }, rule);
          break;
        case "assign":
          if (issue.assigneeId !== then.userId) update(issue, { assigneeId: then.userId, watcherIds: [...new Set([...(issue.watcherIds ?? []), then.userId])] }, rule);
          break;
        case "label":
          if (!issue.labels.some((label) => label.toLowerCase() === then.value.toLowerCase())) update(issue, { labels: [...issue.labels, then.value] }, rule);
          break;
        case "status":
          if (issue.statusId !== then.statusId) update(issue, { statusId: then.statusId }, rule);
          break;
        case "current_sprint":
          if (workspace.sprint && issue.sprintId !== workspace.sprint.id) update(issue, { sprintId: workspace.sprint.id }, rule);
          break;
        case "close_children": {
          const done = [...workspace.workflow.statuses].sort((a, b) => a.position - b.position).find((status) => status.category === "done");
          const doneIds = new Set(workspace.workflow.statuses.filter((status) => status.category === "done").map((status) => status.id));
          if (!done) break;
          for (const child of workspace.issues.filter((item) => item.parentId === issue.id && !item.archived && !doneIds.has(item.statusId))) update(child, { statusId: done.id }, rule);
          break;
        }
      }
    }
  }
  return applied;
}

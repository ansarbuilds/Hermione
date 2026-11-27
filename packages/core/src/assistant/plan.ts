import { toolByName, type ToolCall } from "./tools";

/**
 * Limits on what one request may change (D17), and the plan shown before
 * several changes run (D6).
 *
 * - More than MAX_WRITES changes in one request are refused outright.
 * - A model's answer with more than one change, or any answer with more than
 *   PLAN_ABOVE, is shown as a plan first: each step in words, with Apply,
 *   untick to leave a step out, or Cancel. The built-in engine's single, plainly
 *   worded changes run at once, as before; Undo is under every answer.
 */
export const MAX_WRITES = 25;
export const PLAN_ABOVE = 5;

export type PlanStep = { call: ToolCall; text: string };

const quote = (value: unknown) => `“${String(value)}”`;
const keys = (value: unknown) => (Array.isArray(value) ? value.join(", ") : String(value ?? ""));

/** One step in plain words: "Move HER-3 to Done", "Assign HER-2 to Sam". */
export function describe(call: ToolCall): string {
  const a = call.args as Record<string, unknown>;
  switch (call.tool) {
    case "create_issue":
      return `Create ${a.type ?? "an issue"} ${quote(a.summary)}${a.assignee ? ` for ${a.assignee}` : ""}${a.priority ? `, ${a.priority} priority` : ""}`;
    case "update_issues": {
      const parts: string[] = [];
      if (a.status) parts.push(`move to ${a.status}`);
      if (a.assignee) parts.push(a.assignee === "nobody" ? "unassign" : `assign to ${a.assignee}`);
      if (a.priority) parts.push(`set priority ${a.priority}`);
      if (a.due !== undefined) parts.push(a.due ? `due ${a.due}` : "clear the due date");
      if (a.points !== undefined) parts.push(`${a.points} points`);
      if (a.sprint) parts.push(a.sprint === "backlog" ? "move to the backlog" : `move to the ${a.sprint} sprint`);
      if (a.type) parts.push(`make it a ${a.type}`);
      if (a.summary) parts.push(`rename to ${quote(a.summary)}`);
      if (Array.isArray(a.add_labels) && a.add_labels.length) parts.push(`label ${a.add_labels.join(", ")}`);
      if (Array.isArray(a.remove_labels) && a.remove_labels.length) parts.push(`remove label ${a.remove_labels.join(", ")}`);
      const what = parts.join(", ") || "update";
      return `${keys(a.keys)}: ${what}`;
    }
    case "comment":
      return `Comment on ${a.key}: ${quote(String(a.text ?? "").slice(0, 80))}`;
    case "create_sprint":
      return `Plan a new sprint${a.name ? ` called ${quote(a.name)}` : ""}`;
    case "plan_sprint":
      return Array.isArray(a.keys) && a.keys.length ? `Put ${keys(a.keys)} in the ${a.sprint ?? "next"} sprint` : `Fill the ${a.sprint ?? "next"} sprint up to ${a.points ?? 20} points`;
    case "start_sprint":
      return "Start the next sprint";
    case "complete_sprint":
      return `Complete the active sprint (unfinished work to ${a.unfinished === "next" ? "the next sprint" : "the backlog"})`;
    case "create_page":
      return `Write the page ${quote(a.title)}`;
    case "draft":
      return `Draft ${a.kind === "release_notes" ? "release notes" : a.kind === "status_update" ? "a status update" : "the retro"} as a page`;
    case "archive_issues":
      return `Archive ${keys(a.keys)}`;
    default:
      return toolByName.get(call.tool)?.description.replace(/\.$/, "") ?? call.tool;
  }
}

export const writes = (calls: ToolCall[]) => calls.filter((call) => toolByName.get(call.tool)?.kind === "write");

/** What to do with an answer before running it. */
export function review(calls: ToolCall[], source: "builtin" | "model"): { refuse?: string; plan?: PlanStep[] } {
  const changing = writes(calls);
  if (changing.length > MAX_WRITES) {
    return { refuse: `That's ${changing.length} changes at once; I make at most ${MAX_WRITES} per request. Ask for part of it.` };
  }
  if ((source === "model" && changing.length > 1) || changing.length > PLAN_ABOVE) {
    return { plan: calls.map((call) => ({ call, text: describe(call) })) };
  }
  return {};
}

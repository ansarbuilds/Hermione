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
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** "HER-1, HER-2", "12 issues (HER-1, HER-2, HER-3 and 9 more)", or "issues matching “type:bug”". */
function which(a: Record<string, unknown>): string {
  const list = Array.isArray(a.keys) ? a.keys.map(String) : [];
  if (list.length > 4) return `${plural(list.length, "issue")} (${list.slice(0, 3).join(", ")} and ${list.length - 3} more)`;
  if (list.length) return list.join(", ");
  if (typeof a.query === "string" && a.query.trim()) return /^\s*(all|everything|\*)\s*$/i.test(a.query) ? "every issue" : `issues matching “${a.query}”`;
  return "the issues";
}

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
      if (a.priority) parts.push(a.priority === "higher" || a.priority === "lower" ? `${a.priority === "higher" ? "raise" : "lower"} the priority` : `set priority ${a.priority}`);
      if (a.due !== undefined) parts.push(a.due ? `due ${a.due}` : "clear the due date");
      if (Number.isInteger(a.due_shift_days)) parts.push(`move the due date ${Math.abs(a.due_shift_days as number)} days ${(a.due_shift_days as number) < 0 ? "earlier" : "later"}`);
      if (a.start !== undefined) parts.push(a.start ? `start ${a.start}` : "clear the start date");
      if (a.description !== undefined) parts.push(a.description ? "replace the description" : "clear the description");
      if (a.append_description) parts.push("add to the description");
      if (a.parent !== undefined) parts.push(a.parent && a.parent !== "none" ? `put under ${a.parent}` : "remove the parent");
      if (a.release !== undefined) parts.push(a.release && a.release !== "none" ? `add to release ${a.release}` : "take out of its release");
      if (a.goal !== undefined) parts.push(a.goal && a.goal !== "none" ? `count towards “${a.goal}”` : "unlink from its goal");
      if (a.points !== undefined) parts.push(`${a.points} points`);
      if (a.sprint) parts.push(a.sprint === "backlog" ? "move to the backlog" : `move to the ${a.sprint} sprint`);
      if (a.type) parts.push(`make it a ${a.type}`);
      if (a.summary) parts.push(`rename to ${quote(a.summary)}`);
      if (Array.isArray(a.add_labels) && a.add_labels.length) parts.push(`label ${a.add_labels.join(", ")}`);
      if (Array.isArray(a.remove_labels) && a.remove_labels.length) parts.push(a.remove_labels.includes("*") ? "remove every label" : `remove label ${a.remove_labels.join(", ")}`);
      const what = parts.join(", ") || "update";
      return `${which(a)}: ${what}`;
    }
    case "comment":
      return `Comment on ${a.key ?? quote(a.page)}: ${quote(String(a.text ?? "").slice(0, 80))}`;
    case "delete_comment":
      return a.all === true ? `Delete all your comments on ${a.key}` : `Delete your latest comment on ${a.key}`;
    case "clone_issue":
      return `Copy ${a.key} as a new issue`;
    case "rank_issue":
      return a.before ? `Move ${a.key} above ${a.before}` : `Move ${a.key} to the ${a.position === "bottom" ? "bottom" : "top"}`;
    case "log_work":
      return `Log ${a.time} on ${a.key}`;
    case "watch_issue":
      return `${a.on === false ? "Stop watching" : "Watch"} ${a.key}`;
    case "vote_issue":
      return `${a.on === false ? "Take back your vote on" : "Vote for"} ${a.key}`;
    case "unlink_issues":
      return `Unlink ${a.key} and ${a.other}`;
    case "triage_issues":
      return `${String(a.decision ?? "accept").replace(/^./, (c) => c.toUpperCase())} ${Array.isArray(a.keys) && a.keys.length ? keys(a.keys) : "everything in Triage"}`;
    case "unarchive_issues":
      return `Bring back ${Array.isArray(a.keys) && a.keys.length ? keys(a.keys) : "every archived issue"}`;
    case "update_sprint":
      return `Change ${a.sprint && a.sprint !== "current" ? a.sprint : "the current sprint"}${a.name ? `: rename to ${quote(a.name)}` : ""}${a.goal !== undefined ? `: goal ${quote(a.goal)}` : ""}${a.extend_days ? `: ${(a.extend_days as number) > 0 ? "extend" : "shorten"} by ${Math.abs(a.extend_days as number)} days` : ""}${a.ends ? `: end ${a.ends}` : ""}`;
    case "delete_sprint":
      return `Delete ${a.sprint && a.sprint !== "next" ? a.sprint : "the next planned sprint"} (its issues go back to the backlog)`;
    case "create_release":
      return `Add the release ${quote(a.name)}`;
    case "update_release":
      return a.released === true ? `Mark ${quote(a.release)} released` : a.released === false ? `Mark ${quote(a.release)} not released` : `Change the release ${quote(a.release)}`;
    case "delete_release":
      return `Delete the release ${quote(a.release)} (its issues stay)`;
    case "create_goal":
      return `Add the goal ${quote(a.title)}`;
    case "update_page":
      return a.rename ? `Rename the page ${quote(a.title)} to ${quote(a.rename)}` : a.body !== undefined ? `Replace the text of ${quote(a.title)}` : `Add to the page ${quote(a.title)}`;
    case "move_page":
      return `Move ${quote(a.title)} ${a.under && !/^top$/i.test(String(a.under)) ? `under ${quote(a.under)}` : "to the top level"}`;
    case "archive_page":
      return `${a.archived === false ? "Bring back" : "Archive"} the page ${quote(a.title)}`;
    case "page_privacy":
      return `Make ${quote(a.title)} ${a.private === false ? "shared" : "private"}`;
    case "issues_from_page":
      return `Make ${a.count ? plural(a.count as number, "issue") : "issues"} from the checklist on ${quote(a.title)}`;
    case "rename_project":
      return a.name ? `Rename the project to ${quote(a.name)}` : "Change the project's description";
    case "create_label":
      return `Add the label ${quote(a.name)}`;
    case "delete_label":
      return `Delete the label ${quote(a.name)} from the project and every issue`;
    case "set_wip_limit":
      return a.limit ? `Limit ${a.status} to ${a.limit}` : `Remove the limit on ${a.status}`;
    case "save_view":
      return `Save the view ${quote(a.name)} (${a.query})`;
    case "create_recurring":
      return `Make ${quote(a.summary)} every ${String(a.every ?? "week").replace("2weeks", "two weeks")}`;
    case "create_sprint":
      return `Plan a new sprint${a.name ? ` called ${quote(a.name)}` : ""}`;
    case "plan_sprint":
      return Array.isArray(a.keys) && a.keys.length ? `Put ${keys(a.keys)} in the ${a.sprint ?? "next"} sprint` : `Fill the ${a.sprint ?? "next"} sprint up to ${a.points ?? 20} points`;
    case "start_sprint":
      return a.sprint && a.sprint !== "next" ? `Start ${a.sprint}` : "Start the next sprint";
    case "complete_sprint":
      return `Complete the active sprint (unfinished work to ${a.unfinished === "next" ? "the next sprint" : "the backlog"})`;
    case "create_page":
      return `Write the page ${quote(a.title)}`;
    case "draft":
      return `Draft ${a.kind === "release_notes" ? "release notes" : a.kind === "status_update" ? "a status update" : a.kind === "spec" ? `a spec for ${a.key}` : "the retro"} as a page`;
    case "archive_issues":
      return `Archive ${which(a)}`;
    case "delete_issues":
      return `Delete ${which(a)} (to the Trash for 30 days)`;
    case "restore_from_trash":
      return a.all === true ? "Restore everything in the Trash" : `Restore ${[keys(a.keys), keys(a.pages)].filter(Boolean).join(", ")} from the Trash`;
    case "clear_project": {
      const c = (a.counts ?? {}) as Partial<Record<"issues" | "pages" | "sprints" | "releases", number>>;
      if (!a.counts) return "Clear the whole project: every issue and page to the Trash, all sprints and releases removed";
      const trash = [c.issues ? plural(c.issues, "issue") : "", c.pages ? plural(c.pages, "page") : ""].filter(Boolean);
      const remove = [c.sprints ? plural(c.sprints, "sprint") : "", c.releases ? plural(c.releases, "release") : ""].filter(Boolean);
      if (!trash.length && !remove.length) return "Clear the project (it's already empty)";
      return `Clear the project: ${[trash.length ? `move ${trash.join(" and ")} to the Trash` : "", remove.length ? `remove ${remove.join(" and ")}` : ""].filter(Boolean).join(", and ")}`;
    }
    case "link_issues":
      return `Link ${a.key} ${String(a.link ?? "relates").replace(/_/g, " ")} ${a.other}`;
    case "delete_page":
      return `Delete the page ${quote(a.title)} (to the Trash)`;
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
  // A change worked out from a query ("all bugs in review") touching more than one issue is always shown first.
  const bulk = changing.some((call) => typeof call.args.query === "string" && call.args.query.trim() && !(Array.isArray(call.args.keys) && call.args.keys.length === 1) && !toolByName.get(call.tool)?.confirm);
  if ((source === "model" && changing.length > 1) || changing.length > PLAN_ABOVE || bulk) {
    return { plan: calls.map((call) => ({ call, text: describe(call) })) };
  }
  return {};
}

/**
 * Everything the assistant may do, as tools with JSON-schema arguments.
 * This one list drives the built-in command engine, a local model's tool
 * calls, and the training data in /ml (exported with `pnpm ai:schema`).
 */

export type ToolName =
  | "navigate"
  | "set_theme"
  | "set_accent"
  | "set_density"
  | "set_text_size"
  | "toggle_sidebar"
  | "search_issues"
  | "summarize"
  | "issue_details"
  | "similar_issues"
  | "catch_up"
  | "create_issue"
  | "clone_issue"
  | "update_issues"
  | "rank_issue"
  | "comment"
  | "delete_comment"
  | "log_work"
  | "watch_issue"
  | "vote_issue"
  | "link_issues"
  | "unlink_issues"
  | "triage_issues"
  | "archive_issues"
  | "unarchive_issues"
  | "delete_issues"
  | "restore_from_trash"
  | "clear_project"
  | "create_sprint"
  | "update_sprint"
  | "delete_sprint"
  | "plan_sprint"
  | "start_sprint"
  | "complete_sprint"
  | "create_release"
  | "update_release"
  | "delete_release"
  | "create_goal"
  | "create_page"
  | "update_page"
  | "read_page"
  | "search_pages"
  | "move_page"
  | "archive_page"
  | "page_privacy"
  | "delete_page"
  | "issues_from_page"
  | "draft"
  | "rename_project"
  | "create_label"
  | "delete_label"
  | "set_wip_limit"
  | "save_view"
  | "create_recurring";

export type ToolCall = { tool: ToolName; args: Record<string, unknown> };

export type ToolSpec = {
  name: ToolName;
  description: string;
  /** "ui" runs in the window, "read" only looks, "write" changes the workspace. */
  kind: "ui" | "read" | "write";
  /** Ask before running. */
  confirm?: boolean;
  parameters: { type: "object"; properties: Record<string, unknown>; required?: string[] };
};

export const views = ["home", "my-day", "board", "backlog", "issues", "sprints", "roadmap", "calendar", "workload", "goals", "reports", "releases", "triage", "pages", "inbox", "settings", "trash"];
export const settingsSections = ["you", "appearance", "plan", "assistant", "keyboard", "project", "workflow", "people", "labels", "fields", "recurring", "automations", "trash", "data", "sync", "privacy", "about"];
const statusHint = "A status name from the workflow, e.g. To do, In progress, In review, Done";
const fields = {
  status: { type: "string", description: statusHint },
  priority: { type: "string", enum: ["highest", "high", "medium", "low", "lowest", "higher", "lower"], description: "higher/lower move it one step from where it is" },
  assignee: { type: "string", description: "A person's @handle or name, 'me', or 'nobody'" },
  points: { type: "integer", minimum: 0, maximum: 100 },
  due: { type: "string", description: "YYYY-MM-DD, or empty to clear" },
  due_shift_days: { type: "integer", description: "Move the due date by this many days (negative is earlier)" },
  start: { type: "string", description: "Start date, YYYY-MM-DD, or empty to clear" },
  type: { type: "string", enum: ["epic", "story", "task", "bug", "subtask"] },
  sprint: { type: "string", description: "'current', 'next', 'backlog', or a sprint name" },
  add_labels: { type: "array", items: { type: "string" } },
  remove_labels: { type: "array", items: { type: "string" }, description: "Labels to take off; ['*'] removes them all" },
  summary: { type: "string" },
  description: { type: "string", description: "Replaces the description; empty clears it" },
  append_description: { type: "string", description: "Added to the end of the description" },
  parent: { type: "string", description: "Parent issue key, or 'none'" },
  release: { type: "string", description: "A release name, 'next', or 'none'" },
  goal: { type: "string", description: "A goal title, or 'none'" },
};

/** Many issues at once, in the issue list's filter words (C8). Used instead of keys. */
const query = {
  type: "string",
  description:
    "Instead of keys: every issue matching this filter, e.g. 'type:bug status:\"in review\"', 'assignee:me is:open', 'label:web', 'sprint:current', 'is:late', 'priority:high', 'is:unassigned', 'due<7d', 'updated<7d', or 'all' for every issue",
};
const keyList = { type: "array", items: { type: "string" }, description: "Issue keys like HER-5" };
const pageTitle = { type: "string", description: "A page title; leave out for the page that is open" };
const obj = (properties: Record<string, unknown>, required?: string[]) => ({ type: "object" as const, properties, ...(required ? { required } : {}) });

export const tools: ToolSpec[] = [
  // The window.
  {
    name: "navigate",
    description: "Open a view, an issue, a page, or a section of Settings.",
    kind: "ui",
    parameters: obj({ view: { type: "string", enum: views }, issue: { type: "string", description: "Open this issue key" }, page: { type: "string", description: "Open the page with this title" }, section: { type: "string", enum: settingsSections, description: "With view settings: the section" } }),
  },
  { name: "set_theme", description: "Switch light, dark, or follow the system.", kind: "ui", parameters: obj({ theme: { type: "string", enum: ["light", "dark", "system"] } }, ["theme"]) },
  { name: "set_accent", description: "Change the accent colour.", kind: "ui", parameters: obj({ accent: { type: "string", enum: ["blue", "violet", "teal", "orange", "rose", "amber", "slate"] } }, ["accent"]) },
  { name: "set_density", description: "Compact or comfortable spacing.", kind: "ui", parameters: obj({ density: { type: "string", enum: ["compact", "comfortable"] } }, ["density"]) },
  { name: "set_text_size", description: "Make text smaller or larger.", kind: "ui", parameters: obj({ size: { type: "string", enum: ["small", "normal", "large", "larger"] } }, ["size"]) },
  { name: "toggle_sidebar", description: "Collapse or expand the sidebar.", kind: "ui", parameters: obj({}) },

  // Looking.
  {
    name: "search_issues",
    description: "Find issues and list them: by a filter query, or by text and simple fields. 'blocked' finds issues waiting on others.",
    kind: "read",
    parameters: obj({ query, text: { type: "string" }, status: fields.status, assignee: fields.assignee, priority: fields.priority, type: fields.type, overdue: { type: "boolean" }, blocked: { type: "boolean" }, release: fields.release, include_pages: { type: "boolean", description: "Also list pages that mention the text" } }),
  },
  {
    name: "summarize",
    description: "Describe the state of things: the sprint (with its goal and points left), my work, what I should do today or next, who is working on what, velocity, a release, or the whole project.",
    kind: "read",
    parameters: obj({ scope: { type: "string", enum: ["sprint", "mine", "today", "next", "people", "velocity", "release", "project"] }, release: { type: "string" } }, ["scope"]),
  },
  {
    name: "issue_details",
    description: "Everything about one issue: description, status, people, dates, subtasks, links and the latest comments. Use for 'tell me about HER-5', 'who has HER-5', 'when is HER-5 due'.",
    kind: "read",
    parameters: obj({ key: { type: "string" } }, ["key"]),
  },
  { name: "similar_issues", description: "Issues that look like this one: possible duplicates.", kind: "read", parameters: obj({ key: { type: "string" }, text: { type: "string", description: "Or describe it" } }) },
  {
    name: "catch_up",
    description: "Summarise what happened lately: on one issue (its changes and comments), or in the whole project.",
    kind: "read",
    parameters: obj({ key: { type: "string", description: "An issue key, or leave out for the project" }, days: { type: "integer", minimum: 1, maximum: 60 } }),
  },

  // Issues.
  {
    name: "create_issue",
    description: "Create one issue. For several, call it once per issue. For a subtask, set type subtask and parent.",
    kind: "write",
    parameters: obj(
      { summary: fields.summary, type: fields.type, priority: fields.priority, assignee: fields.assignee, points: fields.points, due: fields.due, start: fields.start, labels: { type: "array", items: { type: "string" } }, sprint: fields.sprint, parent: { type: "string", description: "Parent issue key" }, status: fields.status, description: { type: "string" }, release: fields.release },
      ["summary"],
    ),
  },
  { name: "clone_issue", description: "Copy an issue, with its fields, as a new one.", kind: "write", parameters: obj({ key: { type: "string" }, summary: { type: "string", description: "A new title; leave out for the same one" } }, ["key"]) },
  {
    name: "update_issues",
    description: "Change fields on issues: by key, or on every issue a query matches. Status, assignee, priority (or one step higher/lower), points, due date (or shift it), start date, type, sprint, labels, title, description, parent, release, goal.",
    kind: "write",
    parameters: obj({ keys: keyList, query, ...fields }),
  },
  {
    name: "rank_issue",
    description: "Move an issue to the top or bottom of its list (backlog or sprint), or just above another issue.",
    kind: "write",
    parameters: obj({ key: { type: "string" }, position: { type: "string", enum: ["top", "bottom"] }, before: { type: "string", description: "Put it just above this issue key" } }, ["key"]),
  },
  {
    name: "comment",
    description: "Add a comment to an issue or a page. @handle mentions people.",
    kind: "write",
    parameters: obj({ key: { type: "string", description: "An issue key" }, page: { type: "string", description: "Or a page title" }, text: { type: "string" } }, ["text"]),
  },
  { name: "delete_comment", description: "Delete my latest comment on an issue, or all of mine with all: true. Other people's comments are never deleted.", kind: "write", confirm: true, parameters: obj({ key: { type: "string" }, all: { type: "boolean" } }, ["key"]) },
  { name: "log_work", description: "Log time spent on an issue, like '2h' or '1h 30m'.", kind: "write", parameters: obj({ key: { type: "string" }, time: { type: "string" }, note: { type: "string" } }, ["key", "time"]) },
  { name: "watch_issue", description: "Start or stop watching an issue.", kind: "write", parameters: obj({ key: { type: "string" }, on: { type: "boolean", description: "false to stop watching" } }, ["key"]) },
  { name: "vote_issue", description: "Vote for an issue, or take the vote back.", kind: "write", parameters: obj({ key: { type: "string" }, on: { type: "boolean", description: "false to take the vote back" } }, ["key"]) },
  {
    name: "link_issues",
    description: "Link two issues: one blocks, relates to, or duplicates the other.",
    kind: "write",
    parameters: obj({ key: { type: "string" }, link: { type: "string", enum: ["blocks", "is_blocked_by", "relates", "duplicates", "is_duplicated_by"] }, other: { type: "string" } }, ["key", "link", "other"]),
  },
  { name: "unlink_issues", description: "Remove every link between two issues.", kind: "write", parameters: obj({ key: { type: "string" }, other: { type: "string" } }, ["key", "other"]) },
  {
    name: "triage_issues",
    description: "Decide on issues waiting in Triage: accept into the backlog, snooze, or decline.",
    kind: "write",
    parameters: obj({ keys: keyList, all: { type: "boolean" }, decision: { type: "string", enum: ["accept", "snooze", "decline"] }, until: { type: "string", description: "For snooze: YYYY-MM-DD" } }, ["decision"]),
  },

  // Cleaning up.
  { name: "archive_issues", description: "Archive issues (hidden, can be restored): by key or by query.", kind: "write", confirm: true, parameters: obj({ keys: keyList, query }) },
  { name: "unarchive_issues", description: "Bring archived issues back.", kind: "write", parameters: obj({ keys: keyList, all: { type: "boolean" } }) },
  { name: "delete_issues", description: "Delete issues, by key or by query. They go to the Trash for 30 days and can be restored.", kind: "write", confirm: true, parameters: obj({ keys: keyList, query }) },
  {
    name: "restore_from_trash",
    description: "Bring deleted issues or pages back from the Trash: by key or page title, or everything with all: true.",
    kind: "write",
    parameters: obj({ keys: keyList, pages: { type: "array", items: { type: "string" }, description: "Page titles" }, all: { type: "boolean" } }),
  },
  {
    name: "clear_project",
    description: "Start the project fresh: move every issue and page to the Trash and remove all sprints and releases. Use for 'delete everything', 'clear the project', 'start over'.",
    kind: "write",
    confirm: true,
    parameters: obj({ parts: { type: "array", items: { type: "string", enum: ["issues", "pages", "sprints", "releases"] }, description: "Leave out to clear all four" } }),
  },

  // Sprints.
  { name: "create_sprint", description: "Plan a new sprint after the last one.", kind: "write", parameters: obj({ name: { type: "string" }, goal: { type: "string" }, weeks: { type: "integer", minimum: 1, maximum: 6 } }) },
  {
    name: "update_sprint",
    description: "Rename a sprint, set its goal, or move its end date (or extend it by some days).",
    kind: "write",
    parameters: obj({ sprint: fields.sprint, name: { type: "string" }, goal: { type: "string" }, ends: { type: "string", description: "YYYY-MM-DD" }, extend_days: { type: "integer", description: "Negative to shorten" } }),
  },
  { name: "delete_sprint", description: "Delete a planned sprint that hasn't started; its issues go back to the backlog.", kind: "write", confirm: true, parameters: obj({ sprint: fields.sprint }) },
  {
    name: "plan_sprint",
    description: "Fill a sprint from the backlog: by keys, or automatically by priority up to a points budget.",
    kind: "write",
    parameters: obj({ sprint: fields.sprint, keys: keyList, points: { type: "integer", description: "Points budget for automatic planning" } }),
  },
  { name: "start_sprint", description: "Start a planned sprint: the next one, or one by name.", kind: "write", parameters: obj({ sprint: fields.sprint }) },
  {
    name: "complete_sprint",
    description: "Complete the active sprint; unfinished issues go to the backlog or the next sprint.",
    kind: "write",
    confirm: true,
    parameters: obj({ unfinished: { type: "string", enum: ["backlog", "next"] } }),
  },

  // Releases and goals.
  { name: "create_release", description: "Add a release (a version), with a date if known.", kind: "write", parameters: obj({ name: { type: "string" }, date: { type: "string", description: "YYYY-MM-DD" }, description: { type: "string" } }, ["name"]) },
  {
    name: "update_release",
    description: "Mark a release released (or not), rename it, or change its date.",
    kind: "write",
    parameters: obj({ release: { type: "string" }, released: { type: "boolean" }, name: { type: "string" }, date: { type: "string" } }, ["release"]),
  },
  { name: "delete_release", description: "Delete a release; its issues stay.", kind: "write", confirm: true, parameters: obj({ release: { type: "string" } }, ["release"]) },
  { name: "create_goal", description: "Add a goal for a quarter. Epics can then count towards it.", kind: "write", parameters: obj({ title: { type: "string" }, quarter: { type: "string", description: "Like 2026-Q4; leave out for this quarter" }, description: { type: "string" } }, ["title"]) },

  // Pages.
  {
    name: "create_page",
    description: "Write a new handbook page.",
    kind: "write",
    parameters: obj({ title: { type: "string" }, body: { type: "string", description: "Markdown" }, parent: { type: "string", description: "Parent page title" } }, ["title"]),
  },
  {
    name: "update_page",
    description: "Change a page: add text at the end (optionally under a new heading), replace its text, or rename it.",
    kind: "write",
    parameters: obj({ title: pageTitle, append: { type: "string", description: "Markdown to add at the end" }, heading: { type: "string", description: "A heading for the added text" }, body: { type: "string", description: "Replaces all the text" }, rename: { type: "string" } }),
  },
  { name: "read_page", description: "Read a page: its outline and text, to answer questions about it or summarise it.", kind: "read", parameters: obj({ title: pageTitle }) },
  {
    name: "search_pages",
    description: "Find handbook pages by words in their title or text, with the matching lines. Use for questions the team's pages may answer.",
    kind: "read",
    parameters: obj({ text: { type: "string" } }, ["text"]),
  },
  { name: "move_page", description: "Put a page under another page, or at the top level.", kind: "write", parameters: obj({ title: pageTitle, under: { type: "string", description: "Parent page title, or 'top'" } }, ["under"]) },
  { name: "archive_page", description: "Archive a page (kept, out of the way), or bring it back.", kind: "write", parameters: obj({ title: pageTitle, archived: { type: "boolean" } }) },
  { name: "page_privacy", description: "Make a page private (only its author sees it) or shared with the project.", kind: "write", parameters: obj({ title: pageTitle, private: { type: "boolean" } }, ["private"]) },
  { name: "delete_page", description: "Delete a page by title. It goes to the Trash and can be restored.", kind: "write", confirm: true, parameters: obj({ title: pageTitle }) },
  {
    name: "issues_from_page",
    description: "Make a task from each open checklist item (or bullet) on a page.",
    kind: "write",
    confirm: true,
    parameters: obj({ title: pageTitle, type: fields.type }),
  },
  {
    name: "draft",
    description: "Write a page from the project's real data: a sprint retro, release notes, a status update, or a spec for an issue.",
    kind: "write",
    parameters: obj(
      {
        kind: { type: "string", enum: ["retro", "release_notes", "status_update", "spec"] },
        sprint: { type: "string", description: "For a retro: a sprint name, or leave out for the one that just ended" },
        release: { type: "string", description: "For release notes: a release name, or leave out for the next one" },
        key: { type: "string", description: "For a spec: the issue" },
      },
      ["kind"],
    ),
  },

  // The project.
  { name: "rename_project", description: "Rename the project, or change its description.", kind: "write", parameters: obj({ name: { type: "string" }, description: { type: "string" } }) },
  { name: "create_label", description: "Add a label to the project's list, with a colour.", kind: "write", parameters: obj({ name: { type: "string" }, color: { type: "string" } }, ["name"]) },
  { name: "delete_label", description: "Delete a label from the project and every issue.", kind: "write", confirm: true, parameters: obj({ name: { type: "string" } }, ["name"]) },
  { name: "set_wip_limit", description: "Limit how many issues a board column should hold, or remove the limit.", kind: "write", parameters: obj({ status: fields.status, limit: { type: "integer", minimum: 0, description: "0 removes the limit" } }, ["status", "limit"]) },
  { name: "save_view", description: "Save a filter as a named view in the issue list.", kind: "write", parameters: obj({ name: { type: "string" }, query: { type: "string" } }, ["name", "query"]) },
  {
    name: "create_recurring",
    description: "An issue that is made again on a schedule.",
    kind: "write",
    parameters: obj({ summary: { type: "string" }, every: { type: "string", enum: ["day", "weekday", "week", "2weeks", "month"] }, first: { type: "string", description: "First due day, YYYY-MM-DD" }, assignee: fields.assignee, type: fields.type, priority: fields.priority, labels: { type: "array", items: { type: "string" } } }, ["summary", "every"]),
  },
];

export const toolByName = new Map(tools.map((tool) => [tool.name, tool]));

/**
 * Which tools a local model is shown. The whole catalog is about 6,800 tokens,
 * which a laptop takes ~11 s to read on every request. So the model always gets
 * the core tools and only the groups the conversation's words point to.
 *
 * The training kit applies the same rule (`pnpm ai:schema` copies these into
 * ml/tools.json), so the model is trained on exactly the lists it will see.
 * Keep the patterns to plain regex that reads the same in JavaScript and
 * Python: words, `|`, `(?:…)`, `?`, `.*`, `\b`, `\d`. Each pattern must start a word
 * (nothing a-z or 0-9 just before it).
 */
export const coreTools: ToolName[] = ["navigate", "search_issues", "summarize", "issue_details", "create_issue", "update_issues", "comment"];

export const toolGroups: { name: string; tools: ToolName[]; words: string }[] = [
  {
    name: "look",
    tools: ["similar_issues", "catch_up"],
    words: "similar|duplicate|dupe|alike|same as|already|exists?|an issue like|like this|catch(?: me)? up|happen|lately|recent|new on|what'?s new|anything new|chang|since|yesterday|last (?:week|day|few)|miss|update me|history|going on",
  },
  {
    name: "issue",
    tools: ["clone_issue", "rank_issue", "delete_comment", "log_work", "watch_issue", "vote_issue", "link_issues", "unlink_issues"],
    words: "clone|cop(?:y|ies)|duplicate|top|bottom|rank|above|below|first|last|comment|log|spent|took|hours?|\\d+ ?(?:h|m|min)\\b|minutes?|time|watch|follow|notif|subscri|vote|upvote|\\+1|link|block|relate|depend|connect|unlink|detach",
  },
  { name: "triage", tools: ["triage_issues"], words: "triage|accept|decline|reject|snooze|later|inbox|incoming|waiting|new requests?" },
  {
    name: "cleanup",
    tools: ["archive_issues", "unarchive_issues", "delete_issues", "restore_from_trash", "clear_project"],
    words: "archiv|unarchiv|del|remov|rmv|trash|bin\\b|restore|undelete|recover|undo|bring\\b.*\\bback|back from|get rid|clear|wipe|nuke|scratch|fresh|start over|reset|empty|clean|old|stale|done ones|closed|everything",
  },
  {
    name: "sprints",
    tools: ["create_sprint", "update_sprint", "delete_sprint", "plan_sprint", "start_sprint", "complete_sprint"],
    words: "sprint|iteration|cycle|kick ?off|wrap(?:ping)? up|finish|complete|close out|plan|fill|extend|push back|goal|points? budget|capacity",
  },
  {
    name: "releases",
    tools: ["create_release", "update_release", "delete_release", "create_goal"],
    words: "release|version|ship|launch|v\\d|\\d+\\.\\d|goal|quarter|q[1-4]\\b|okr|objective|target|milestone",
  },
  {
    name: "pages",
    tools: ["create_page", "update_page", "read_page", "search_pages", "move_page", "archive_page", "page_privacy", "delete_page", "issues_from_page", "draft"],
    words: "page|doc|handbook|wiki|note|write|draft|retro|changelog|recap|tl;?dr|gist|prepare|this week'?s update|weekly update|write-?up|put together|status update|summar|report|announce|checklist|bullet|section|heading|top level|under|nest|move|archiv|private|share|policy|process|guide|onboard|read|how (?:do|does|did|should|to|can)|what(?:'s| is| are) (?:our|the)|where (?:do|does|is|are)|who (?:do|should)|explain|tell me about|according|written|says",
  },
  {
    name: "project",
    tools: ["rename_project", "create_label", "delete_label", "set_wip_limit", "save_view", "create_recurring"],
    words: "rename|name|project|label|tag|wip|limit|column|max|view|save|filter|recurring|every|repeat|weekly|daily|monthly|each (?:day|week|month)|schedule|automat|whenever",
  },
  {
    name: "look and feel",
    tools: ["set_theme", "set_accent", "set_density", "set_text_size", "toggle_sidebar"],
    words: "theme|dark|light|night|bright|accent|colou?r|blue|violet|purple|teal|orange|rose|pink|amber|yellow|slate|grey|gray|graphite|charcoal|black|white|monochrome|gold|silver|emerald|green|mint|lime|crimson|coral|magenta|navy|red|cyan|indigo|lavender|warm|cool|density|dense|compact|comfortable|spac|cramped|tight|breathing|room|airy|fit more|on screen|text|font|bigger|smaller|larger|read|zoom|sidebar|side bar|menu|panel|hide|collapse|expand|appearance|look",
  },
];

/** The tools to show for a conversation: the core ones and every group its words point to, in catalog order. */
export function toolsFor(texts: string[]): Set<ToolName> {
  const said = texts.join("\n").toLowerCase();
  const chosen = new Set<ToolName>(coreTools);
  for (const group of toolGroups) {
    if (new RegExp(`(?<![a-z0-9])(?:${group.words})`).test(said)) for (const name of group.tools) chosen.add(name);
  }
  return chosen;
}

/** The catalog (or the chosen part of it) in OpenAI tool format, for local model servers (llama.cpp, Ollama, vLLM). */
export function openAiTools(only?: Set<ToolName>) {
  return tools.filter((tool) => !only || only.has(tool.name)).map((tool) => ({ type: "function", function: { name: tool.name, description: tool.description, parameters: tool.parameters } }));
}

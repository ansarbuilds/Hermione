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
  | "create_issue"
  | "update_issues"
  | "comment"
  | "create_sprint"
  | "plan_sprint"
  | "start_sprint"
  | "complete_sprint"
  | "create_page"
  | "draft"
  | "catch_up"
  | "archive_issues";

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

const views = ["home", "board", "backlog", "issues", "sprints", "roadmap", "releases", "pages", "inbox", "settings"];
const statusHint = "A status name from the workflow, e.g. To do, In progress, In review, Done";
const fields = {
  status: { type: "string", description: statusHint },
  priority: { type: "string", enum: ["highest", "high", "medium", "low", "lowest"] },
  assignee: { type: "string", description: "A person's @handle or name, 'me', or 'nobody'" },
  points: { type: "integer", minimum: 0, maximum: 100 },
  due: { type: "string", description: "YYYY-MM-DD, or empty to clear" },
  type: { type: "string", enum: ["epic", "story", "task", "bug", "subtask"] },
  sprint: { type: "string", description: "'current', 'next', 'backlog', or a sprint name" },
  add_labels: { type: "array", items: { type: "string" } },
  remove_labels: { type: "array", items: { type: "string" } },
  summary: { type: "string" },
};

export const tools: ToolSpec[] = [
  {
    name: "navigate",
    description: "Open a view of the current project.",
    kind: "ui",
    parameters: { type: "object", properties: { view: { type: "string", enum: views }, issue: { type: "string", description: "Open this issue key instead" } } },
  },
  { name: "set_theme", description: "Switch light, dark, or follow the system.", kind: "ui", parameters: { type: "object", properties: { theme: { type: "string", enum: ["light", "dark", "system"] } }, required: ["theme"] } },
  { name: "set_accent", description: "Change the accent colour.", kind: "ui", parameters: { type: "object", properties: { accent: { type: "string", enum: ["blue", "violet", "teal", "orange", "rose", "amber", "slate"] } }, required: ["accent"] } },
  { name: "set_density", description: "Compact or comfortable spacing.", kind: "ui", parameters: { type: "object", properties: { density: { type: "string", enum: ["compact", "comfortable"] } }, required: ["density"] } },
  { name: "set_text_size", description: "Make text smaller or larger.", kind: "ui", parameters: { type: "object", properties: { size: { type: "string", enum: ["small", "normal", "large", "larger"] } }, required: ["size"] } },
  { name: "toggle_sidebar", description: "Collapse or expand the sidebar.", kind: "ui", parameters: { type: "object", properties: {} } },
  {
    name: "search_issues",
    description: "Find issues by text and filters, and list them.",
    kind: "read",
    parameters: { type: "object", properties: { text: { type: "string" }, status: fields.status, assignee: fields.assignee, priority: fields.priority, type: fields.type, overdue: { type: "boolean" } } },
  },
  { name: "summarize", description: "Describe the state of the sprint, my work, or the whole project.", kind: "read", parameters: { type: "object", properties: { scope: { type: "string", enum: ["sprint", "mine", "project"] } }, required: ["scope"] } },
  {
    name: "create_issue",
    description: "Create one issue.",
    kind: "write",
    parameters: {
      type: "object",
      properties: { summary: fields.summary, type: fields.type, priority: fields.priority, assignee: fields.assignee, points: fields.points, due: fields.due, labels: { type: "array", items: { type: "string" } }, sprint: fields.sprint, parent: { type: "string", description: "Parent issue key" }, status: fields.status, description: { type: "string" } },
      required: ["summary"],
    },
  },
  {
    name: "update_issues",
    description: "Change fields on one or more issues by key.",
    kind: "write",
    parameters: {
      type: "object",
      properties: { keys: { type: "array", items: { type: "string" }, description: "Issue keys like HER-5" }, ...fields },
      required: ["keys"],
    },
  },
  { name: "comment", description: "Add a comment to an issue.", kind: "write", parameters: { type: "object", properties: { key: { type: "string" }, text: { type: "string" } }, required: ["key", "text"] } },
  {
    name: "create_sprint",
    description: "Plan a new sprint after the last one.",
    kind: "write",
    parameters: { type: "object", properties: { name: { type: "string" }, goal: { type: "string" }, weeks: { type: "integer", minimum: 1, maximum: 6 } } },
  },
  {
    name: "plan_sprint",
    description: "Fill a sprint from the backlog: by keys, or automatically by priority up to a points budget.",
    kind: "write",
    parameters: { type: "object", properties: { sprint: fields.sprint, keys: { type: "array", items: { type: "string" } }, points: { type: "integer", description: "Points budget for automatic planning" } } },
  },
  { name: "start_sprint", description: "Start the next planned sprint.", kind: "write", parameters: { type: "object", properties: { sprint: fields.sprint } } },
  {
    name: "complete_sprint",
    description: "Complete the active sprint; unfinished issues go to the backlog or the next sprint.",
    kind: "write",
    confirm: true,
    parameters: { type: "object", properties: { unfinished: { type: "string", enum: ["backlog", "next"] } } },
  },
  {
    name: "create_page",
    description: "Write a new handbook page.",
    kind: "write",
    parameters: { type: "object", properties: { title: { type: "string" }, body: { type: "string", description: "Markdown" }, parent: { type: "string", description: "Parent page title" } }, required: ["title"] },
  },
  {
    name: "draft",
    description: "Write a page from the project's real data: a sprint retro, release notes, or a status update.",
    kind: "write",
    parameters: {
      type: "object",
      properties: {
        kind: { type: "string", enum: ["retro", "release_notes", "status_update"] },
        sprint: { type: "string", description: "For a retro: a sprint name, or leave out for the one that just ended" },
        release: { type: "string", description: "For release notes: a release name, or leave out for the next one" },
      },
      required: ["kind"],
    },
  },
  {
    name: "catch_up",
    description: "Summarise what happened lately: on one issue (its changes and comments), or in the whole project.",
    kind: "read",
    parameters: { type: "object", properties: { key: { type: "string", description: "An issue key, or leave out for the project" }, days: { type: "integer", minimum: 1, maximum: 60 } } },
  },
  { name: "archive_issues", description: "Archive issues (hidden, can be restored).", kind: "write", confirm: true, parameters: { type: "object", properties: { keys: { type: "array", items: { type: "string" } } }, required: ["keys"] } },
];

export const toolByName = new Map(tools.map((tool) => [tool.name, tool]));

/** The catalog in OpenAI tool format, for local model servers (llama.cpp, Ollama, vLLM). */
export function openAiTools() {
  return tools.map((tool) => ({ type: "function", function: { name: tool.name, description: tool.description, parameters: tool.parameters } }));
}

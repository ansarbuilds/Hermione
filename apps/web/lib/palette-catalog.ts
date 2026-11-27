import type { IconName } from "@/components/icons";

/**
 * Every setting, as somewhere ⌘K can take you (C17). Words are what people
 * might type; the label is what they see.
 */
export const settingsCatalog: { section: string; label: string; icon: IconName; words: string }[] = [
  { section: "you", label: "Your name and handle", icon: "user", words: "profile me account avatar email" },
  { section: "plan", label: "Plan and licence", icon: "sparkles", words: "pro subscription billing licence license key upgrade trial" },
  { section: "assistant", label: "Assistant settings", icon: "zap", words: "ai model llama server hermione ai web search training examples log" },
  { section: "assistant", label: "Assistant's recent actions", icon: "history", words: "ai log undo history export training data" },
  { section: "project", label: "Project name and key", icon: "folder", words: "rename description triage" },
  { section: "project", label: "Turn Triage on or off", icon: "layers", words: "inbox capture quick add triage" },
  { section: "workflow", label: "Workflow statuses", icon: "board", words: "columns status wip limit rename reorder" },
  { section: "people", label: "People and roles", icon: "users", words: "members invite admin viewer contributor permissions team" },
  { section: "labels", label: "Labels and colours", icon: "hash", words: "tags label colour color" },
  { section: "fields", label: "Custom fields", icon: "layers", words: "fields number select date text" },
  { section: "recurring", label: "Recurring issues", icon: "history", words: "repeat schedule every week monday" },
  { section: "automations", label: "Automations", icon: "zap", words: "rules when then automatic workflow chores trigger" },
  { section: "trash", label: "Trash: restore deleted issues and pages", icon: "folder", words: "deleted undelete recover restore bin empty" },
  { section: "data", label: "Your data: export, import, backups", icon: "hard-drive", words: "export import backup json csv jira delete project folder" },
  { section: "sync", label: "Sync between devices", icon: "cloud", words: "devices relay pair iphone ipad end-to-end encryption" },
  { section: "privacy", label: "Privacy", icon: "shield", words: "telemetry crash reports network what leaves" },
  { section: "about", label: "About Hermione", icon: "book", words: "version updates licence open source credits data folder" },
];

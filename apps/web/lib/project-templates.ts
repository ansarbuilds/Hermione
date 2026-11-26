import type { ToolCall } from "@hermione/core/assistant";

/** Starting points for a new project. "blank" has only the welcome page. */
export const templates = {
  blank: { name: "Blank", detail: "Just a welcome page" },
  software: { name: "Software team", detail: "A running sprint, bugs and a feature epic" },
  personal: { name: "Personal", detail: "Errands, a trip and a reading list" },
  marketing: { name: "Marketing", detail: "A launch campaign with content and events" },
} as const;

export type TemplateId = keyof typeof templates;

export function isTemplate(value: unknown): value is TemplateId {
  return typeof value === "string" && value in templates;
}

const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

/**
 * The calls that fill a template. Keys are predictable because the project is
 * new: issues are numbered from 1 in the order they're created.
 */
export function templateCalls(id: TemplateId, key: string): ToolCall[] {
  const k = (n: number) => `${key}-${n}`;
  const issue = (args: Record<string, unknown>): ToolCall => ({ tool: "create_issue", args });
  if (id === "software") {
    return [
      issue({ summary: "Accounts and sign-in", type: "epic", priority: "high", description: "Everything people need to sign up, sign in and recover an account." }),
      issue({ summary: "Sign up with email", type: "story", parent: k(1), points: 5, status: "done" }),
      issue({ summary: "Reset a forgotten password", type: "story", parent: k(1), points: 3, status: "in_progress", assignee: "me" }),
      issue({ summary: "Sign in with a passkey", type: "story", parent: k(1), points: 8 }),
      issue({ summary: "Sign-in button does nothing on slow networks", type: "bug", priority: "high", points: 2, labels: ["auth"], assignee: "me", due: day(2) }),
      issue({ summary: "Error message overlaps the form on small phones", type: "bug", priority: "medium", points: 1, labels: ["design"], status: "in_review" }),
      issue({ summary: "Set up error reporting", type: "task", priority: "medium", points: 2 }),
      issue({ summary: "Write the API guide", type: "task", priority: "low", points: 3, labels: ["docs"] }),
      { tool: "create_sprint", args: { name: "Sprint 1", goal: "People can sign up and recover their account", weeks: 2 } },
      { tool: "plan_sprint", args: { sprint: "Sprint 1", keys: [k(2), k(3), k(5), k(6), k(7)] } },
      { tool: "start_sprint", args: { sprint: "Sprint 1" } },
      { tool: "create_page", args: { title: "How we work", body: "## Sprints\n\nTwo weeks, planned on Monday, demo on the last Friday.\n\n## Definition of done\n\n- Reviewed by one person\n- Tested on a phone\n- Release notes written" } },
    ];
  }
  if (id === "personal") {
    return [
      issue({ summary: "Renew passport", type: "task", priority: "high", due: day(10), assignee: "me" }),
      issue({ summary: "Book the dentist", type: "task", priority: "medium", due: day(5) }),
      issue({ summary: "Fix the bike's back brake", type: "task", priority: "low" }),
      issue({ summary: "Trip to Lisbon", type: "epic", priority: "medium", description: "Five days in May." }),
      issue({ summary: "Book flights", type: "task", parent: k(4), status: "done" }),
      issue({ summary: "Find a place to stay near Alfama", type: "task", parent: k(4), status: "in_progress" }),
      issue({ summary: "Plan a day trip to Sintra", type: "task", parent: k(4) }),
      issue({ summary: "Read: The Left Hand of Darkness", type: "story", labels: ["reading"] }),
      issue({ summary: "Read: Four Thousand Weeks", type: "story", labels: ["reading"], status: "done" }),
      { tool: "create_page", args: { title: "Packing list", body: "- [ ] Passport\n- [ ] Chargers\n- [ ] Walking shoes\n- [ ] Rain jacket" } },
    ];
  }
  if (id === "marketing") {
    return [
      issue({ summary: "Spring launch campaign", type: "epic", priority: "high", description: "Announce version 2 to existing customers and new audiences." }),
      issue({ summary: "Write the launch blog post", type: "story", parent: k(1), assignee: "me", status: "in_progress", due: day(7), labels: ["content"] }),
      issue({ summary: "Record a 60-second demo video", type: "story", parent: k(1), labels: ["video"] }),
      issue({ summary: "Email to existing customers", type: "task", parent: k(1), due: day(14), labels: ["email"] }),
      issue({ summary: "Social posts for launch week", type: "task", parent: k(1), labels: ["social"] }),
      issue({ summary: "Update the pricing page", type: "task", priority: "high", labels: ["website"], status: "in_review" }),
      issue({ summary: "Book a booth at the March meetup", type: "task", labels: ["events"], status: "done" }),
      issue({ summary: "Monthly newsletter", type: "task", priority: "low", labels: ["email"] }),
      { tool: "create_page", args: { title: "Brand voice", body: "## We sound\n\n- Plain and warm\n- Specific: numbers and examples\n\n## We avoid\n\n- Jargon\n- Exclamation marks in headlines" } },
    ];
  }
  return [];
}

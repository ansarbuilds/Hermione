/** What changed in each release, newest first. Shown once after an update. Plain words, no jargon. */
export type Release = { version: string; date: string; items: { title: string; body: string }[] };

export const changelog: Release[] = [
  {
    version: "0.4.3",
    date: "2026-12",
    items: [
      { title: "The backlog is on the board", body: "Everything no sprint has claimed sits under the board, ranked. Tick the issues you want and Move to your sprint. The Backlog tab is gone; old links land on the board." },
      { title: "Cards open to their details", body: "Click anywhere on a card for its side panel: status, people, the description and the latest comments. ⌘-click still opens the whole issue." },
      { title: "A board with no sprint", body: "If no sprint is running, the board is a kanban of every open issue instead of an empty page. Archived issues stay in the backlog panel, dimmed, and saved backlog views are still there." },
      { title: "A quieter sidebar", body: "Goals has its own icon. Calendar, Workload, Goals, Reports and Releases sit under More." },
    ],
  },
  {
    version: "0.4.2",
    date: "2026-12",
    items: [
      { title: "The backlog is on the board", body: "Everything no sprint has claimed sits under the board, ranked, with what you'd do next first. Tick the issues you want and Move to your sprint. The Backlog tab is gone; old links land on the board." },
      { title: "Cards open to their details", body: "Click anywhere on a card for its side panel: status, people, the description and the latest comments, with a link to the full issue. ⌘-click still opens the whole issue." },
    ],
  },
  {
    version: "0.4.1",
    date: "2026-12",
    items: [
      { title: "An Epics page", body: "Every epic in one place, like Hermione or Sirius, with how much is done and what's overdue or blocked. Open one for its numbers, open work and latest comments." },
      { title: "Commits and pushes on your issues", body: "Commit or push from any editor with an issue key like AB-12 in the message, and Hermione adds a comment to that issue. \"Fixes AB-12\" moves it to Done. Set it up with one command; see the guide." },
      { title: "AI apps work while Hermione is minimized", body: "Claude Code, Delta and other AI apps no longer wait for you to bring the window back." },
      { title: "Pro and version polish", body: "Get Pro in Settings → Plan now opens the user guide instead of internal notes, and the bundled AI-app bridge reports the current app version." },
    ],
  },
  {
    version: "0.4.0",
    date: "2026-12",
    items: [
      { title: "A new look, and make it yours", body: "A calmer, Mac-like design with six themes, any accent colour, your own type and corners, or your own picture behind it all." },
      { title: "A smarter Hermione AI", body: "Both models were retrained and know every tool. Hermione AI gets 96% of test requests exactly right, Hermione AI + Web 97%. Download the new version in Settings → Assistant." },
      { title: "An assistant that gets what you mean", body: "Several things in one sentence, typos, \"it\" for the issue you just made, and follow-ups like \"same for HER-6\" or \"oops, I meant in progress\"." },
      { title: "28 new things it can do", body: "Edit and summarise pages, turn a page into tasks, create releases and goals, log time, triage issues, change the sprint, and more." },
      { title: "Safer changes", body: "Questions never change anything, removing a label never deletes the issue, and narrow deletes only touch what you named." },
      { title: "Undo the right thing", body: "Each answer is one step in History, named after what you asked. Type \"undo\" or \"redo\" in the chat too." },
      { title: "Use Hermione from AI apps", body: "Claude Code, Delta, Antigravity and other AI apps can work with your issues, sprints and pages. Changes show at once and Undo takes them back." },
      { title: "Dates you can trust", body: "\"Due friday\" lands on Friday, and \"overdue\" and \"due today\" follow your own time zone." },
    ],
  },
  {
    version: "0.3.0",
    date: "2026-11",
    items: [
      { title: "Hermione AI on your Mac", body: "Pro can download Hermione's own model and run the assistant without the internet. Pause and resume big downloads any time." },
      { title: "Web answers", body: "Hermione AI + Web can look things up for you. Only the search words leave your Mac." },
      { title: "A tidier Settings", body: "Settings now has sections for you, your plan, the assistant, each project, privacy and this Mac." },
      { title: "Examples in one click", body: "Empty lists offer realistic examples to try things out. One Undo removes them." },
      { title: "Copy diagnostics", body: "Settings → About builds a short report for bug reports, without any of your project text." },
      { title: "Find it from Spotlight", body: "Issues and pages show up in macOS search and open straight in Hermione. Turn it off in Settings → Privacy." },
      { title: "Visual editing and diagrams", body: "Every page has a Visual tab, and mermaid flowcharts and sequence diagrams are drawn right in the page." },
      { title: "Reports, goals and all projects", body: "Cycle time, cumulative flow, quarterly goals with linked epics, and one page with every project's progress." },
      { title: "Move in and move out", body: "Import from Jira, Linear, Trello or GitHub. Export everything as Markdown, or a page as a PDF." },
      { title: "Rules that do the busywork", body: "Workflow rules decide what an issue needs before it moves; automations set priority, assign or label for you." },
    ],
  },
  {
    version: "0.2.0",
    date: "2026-11",
    items: [
      { title: "A fresh look", body: "New colours, type and motion, with light and dark themes and your choice of accent." },
      { title: "Welcome", body: "A short setup that asks your name and what you do, then picks a starting project." },
    ],
  },
];

/** Compare dotted versions numerically. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(/[.-]/).map((part) => Number.parseInt(part, 10) || 0);
  const pb = b.split(/[.-]/).map((part) => Number.parseInt(part, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff) return diff;
  }
  return 0;
}

/** Releases newer than `seen`, up to and including `current`. */
export function releasesBetween(seen: string, current: string): Release[] {
  return changelog.filter((release) => compareVersions(release.version, seen) > 0 && compareVersions(release.version, current) <= 0);
}

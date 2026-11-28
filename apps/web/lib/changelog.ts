/** What changed in each release, newest first. Shown once after an update. Plain words, no jargon. */
export type Release = { version: string; date: string; items: { title: string; body: string }[] };

export const changelog: Release[] = [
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

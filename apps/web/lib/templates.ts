export type PageTemplate = { id: string; name: string; description: string; icon: string; title: string; body: string };

const today = () => new Date().toISOString().slice(0, 10);

export function pageTemplates(): PageTemplate[] {
  return [
    {
      id: "blank",
      name: "Blank page",
      description: "Start from nothing.",
      icon: "📄",
      title: "",
      body: "",
    },
    {
      id: "meeting",
      name: "Meeting notes",
      description: "Agenda, notes, decisions and follow-ups.",
      icon: "🗓️",
      title: `Meeting notes ${today()}`,
      body: `## Attendees\n\n- @mina\n\n## Agenda\n\n1. \n\n## Notes\n\n\n## Decisions\n\n- \n\n## Action items\n\n- [ ] \n`,
    },
    {
      id: "decision",
      name: "Decision record",
      description: "Context, options, the decision, and what follows.",
      icon: "⚖️",
      title: "Decision: ",
      body: `## Status\n\nProposed · ${today()}\n\n## Context\n\nWhat is the situation that needs a decision?\n\n## Options\n\n| Option | For | Against |\n| --- | --- | --- |\n|  |  |  |\n\n## Decision\n\n\n## Consequences\n\n- \n`,
    },
    {
      id: "retro",
      name: "Retrospective",
      description: "What went well, what didn't, what to change.",
      icon: "🔁",
      title: `Retrospective ${today()}`,
      body: `## What went well\n\n- \n\n## What didn't\n\n- \n\n## What we'll try next\n\n- [ ] \n`,
    },
    {
      id: "brief",
      name: "Project brief",
      description: "Goal, scope, milestones and risks.",
      icon: "🎯",
      title: "Brief: ",
      body: `## Goal\n\n\n## Why now\n\n\n## Scope\n\n**In:**\n\n- \n\n**Out:**\n\n- \n\n## Milestones\n\n| Milestone | Date |\n| --- | --- |\n|  |  |\n\n## Risks\n\n- \n`,
    },
    {
      id: "howto",
      name: "How-to guide",
      description: "Steps someone can follow without asking.",
      icon: "🧭",
      title: "How to ",
      body: `## Before you start\n\n- \n\n## Steps\n\n1. \n2. \n3. \n\n## If something goes wrong\n\n\n`,
    },
  ];
}

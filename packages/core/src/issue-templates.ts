import type { IssueType, Priority } from "@hermione/domain";

/** Starting points for a new issue (C7): a type, a priority, and a description to fill in. */
export type IssueTemplate = { id: string; name: string; type: IssueType; priority: Priority; labels: string[]; description: string };

export const issueTemplates: IssueTemplate[] = [
  {
    id: "bug",
    name: "Bug",
    type: "bug",
    priority: "high",
    labels: ["bug"],
    description: "## What happened\n\n\n\n## Steps to reproduce\n\n1. \n2. \n3. \n\n## What should happen\n\n\n\n## Where\n\n- Version: \n- Device: \n",
  },
  {
    id: "feature",
    name: "Feature",
    type: "story",
    priority: "medium",
    labels: [],
    description: "## The problem\n\nAs a …, I want …, so that ….\n\n## The idea\n\n\n\n## Done when\n\n- [ ] \n- [ ] \n",
  },
  {
    id: "chore",
    name: "Chore",
    type: "task",
    priority: "low",
    labels: ["chore"],
    description: "## What to do\n\n\n\n## Why now\n\n",
  },
];

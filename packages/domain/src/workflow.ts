import type { StatusCategory } from "./types";

export const defaultSoftwareStatuses: {
  key: string;
  name: string;
  category: StatusCategory;
  position: number;
}[] = [
  { key: "todo", name: "To do", category: "todo", position: 0 },
  { key: "in_progress", name: "In progress", category: "in_progress", position: 1 },
  { key: "in_review", name: "In review", category: "in_progress", position: 2 },
  { key: "done", name: "Done", category: "done", position: 3 },
];

export const defaultTransitions: { name: string; from: string; to: string }[] = [
  { name: "Start", from: "todo", to: "in_progress" },
  { name: "Send to review", from: "in_progress", to: "in_review" },
  { name: "Complete", from: "in_review", to: "done" },
  { name: "Reopen", from: "done", to: "todo" },
  { name: "Return to progress", from: "in_review", to: "in_progress" },
];

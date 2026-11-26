import type { IssueType, Priority } from "@hermione/domain";

export const priorityLabel: Record<Priority, string> = { highest: "Highest", high: "High", medium: "Medium", low: "Low", lowest: "Lowest" };
export const typeLabel: Record<IssueType, string> = { epic: "Epic", story: "Story", task: "Task", bug: "Bug", subtask: "Subtask" };
export const issueTypes = Object.keys(typeLabel) as IssueType[];
export const priorities = Object.keys(priorityLabel) as Priority[];

export function formatDay(isoDate: string): string {
  const [year, month, day] = isoDate.slice(0, 10).split("-").map(Number);
  if (!year || !month || !day) return isoDate;
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(year, month - 1, day)));
}

export function formatMinutes(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return "0m";
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return h ? (m ? `${h}h ${m}m` : `${h}h`) : `${m}m`;
}

/** "1h 30m", "90m", "2h", "1.5h", "1d" (8 hours) or a bare number of minutes → minutes. */
export function parseDuration(input: string): number | null {
  const text = input.trim().toLowerCase();
  if (!text) return null;
  if (/^\d+$/.test(text)) return Number(text) || null;
  let total = 0;
  let matched = false;
  for (const match of text.matchAll(/(\d+(?:\.\d+)?)\s*(d|h|m)/g)) {
    matched = true;
    const n = Number(match[1]);
    total += match[2] === "d" ? n * 8 * 60 : match[2] === "h" ? n * 60 : n;
  }
  if (!matched || text.replace(/(\d+(?:\.\d+)?)\s*(d|h|m)/g, "").trim() !== "") return null;
  const minutes = Math.round(total);
  return minutes > 0 ? minutes : null;
}

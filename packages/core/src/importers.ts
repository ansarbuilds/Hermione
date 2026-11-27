import type { Workspace } from "@hermione/domain";
import { parseCsv } from "./csv";
import { invalid } from "./context";
import type { ImportRow } from "./project";

/**
 * Turn another tool's export into import rows (C37): Jira and Linear CSV,
 * Trello board JSON, GitHub Issues JSON (from the API or `gh issue list --json`),
 * or Hermione's own CSV columns. Statuses are matched by name, then by what
 * they mean (done, in progress), so nothing lands somewhere odd.
 */
export type ImportSource = "hermione" | "jira" | "linear" | "trello" | "github";
export const importSourceLabel: Record<ImportSource, string> = { hermione: "CSV", jira: "Jira", linear: "Linear", trello: "Trello", github: "GitHub" };

const DONE = /^(done|closed|complete(d)?|resolved|fixed|shipped|released|canceled|cancelled|won'?t (do|fix)|duplicate)$/i;
const DOING = /(progress|doing|review|started|active|testing|qa)/i;

/** The name of this project's status that best fits another tool's status. */
function statusFor(workspace: Workspace, name: string, closed = false): string {
  const statuses = [...workspace.workflow.statuses].sort((a, b) => a.position - b.position);
  const exact = statuses.find((status) => status.name.toLowerCase() === name.trim().toLowerCase());
  if (exact) return exact.name;
  const category = closed || DONE.test(name.trim()) ? "done" : DOING.test(name) ? "in_progress" : "todo";
  return (statuses.find((status) => status.category === category) ?? statuses[0])?.name ?? "";
}

function priorityFor(name: string): string {
  const value = name.trim().toLowerCase();
  if (/^(urgent|highest|blocker|critical|p0|1)$/.test(value)) return "highest";
  if (/^(high|major|p1|2)$/.test(value)) return "high";
  if (/^(low|minor|p3|4)$/.test(value)) return "low";
  if (/^(lowest|trivial|p4|5)$/.test(value)) return "lowest";
  return "medium";
}

function typeFor(name: string): string {
  const value = name.trim().toLowerCase();
  if (/bug|defect/.test(value)) return "bug";
  if (/epic/.test(value)) return "epic";
  if (/story|feature/.test(value)) return "story";
  if (/sub-?task/.test(value)) return "subtask";
  return "task";
}

/** "2026-11-27", "2026-11-27T10:00:00Z", "27/Nov/26 3:00 PM", "11/27/2026" → "2026-11-27". */
export function dayOf(value: string | null | undefined): string {
  const text = (value ?? "").trim();
  if (!text) return "";
  const iso = /^(\d{4}-\d{2}-\d{2})/.exec(text);
  if (iso) return iso[1]!;
  const jira = /^(\d{1,2})\/([A-Za-z]{3})\/(\d{2,4})/.exec(text);
  if (jira) {
    const month = "janfebmaraprmayjunjulaugsepoctnovdec".indexOf(jira[2]!.toLowerCase()) / 3 + 1;
    const year = jira[3]!.length === 2 ? `20${jira[3]}` : jira[3]!;
    if (month >= 1) return `${year}-${String(month).padStart(2, "0")}-${jira[1]!.padStart(2, "0")}`;
  }
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(text);
  if (us) return `${us[3]}-${us[1]!.padStart(2, "0")}-${us[2]!.padStart(2, "0")}`;
  const parsed = Date.parse(text);
  return Number.isNaN(parsed) ? "" : new Date(parsed).toISOString().slice(0, 10);
}

const from = (source: ImportSource, id: string, description: string) => (id ? `${description.trim()}${description.trim() ? "\n\n" : ""}_Imported from ${importSourceLabel[source]}: ${id}_` : description.trim());

function fromCsv(workspace: Workspace, text: string): { source: ImportSource; rows: ImportRow[] } {
  const table = parseCsv(text.replace(/^﻿/, ""));
  const rawHeader = (table.shift() ?? []).map((cell) => cell.trim());
  const header = rawHeader.map((cell) => cell.toLowerCase());
  // Jira repeats columns like "Labels" once per value, so gather them all.
  const all = (row: string[], ...names: string[]) => header.flatMap((name, i) => (names.includes(name) ? [row[i] ?? ""] : [])).map((value) => value.trim()).filter(Boolean);
  const one = (row: string[], ...names: string[]) => all(row, ...names)[0] ?? "";

  if (header.includes("issue key") && header.includes("summary")) {
    return {
      source: "jira",
      rows: table.map((row) => ({
        summary: one(row, "summary"),
        type: typeFor(one(row, "issue type")),
        status: statusFor(workspace, one(row, "status"), one(row, "status category").toLowerCase() === "done"),
        priority: priorityFor(one(row, "priority")),
        assignee: one(row, "assignee"),
        points: one(row, "story points", "custom field (story points)", "custom field (story point estimate)"),
        labels: all(row, "labels").join(";"),
        due: dayOf(one(row, "due date", "due")),
        description: from("jira", one(row, "issue key"), one(row, "description")),
      })),
    };
  }
  if (header.includes("title") && (header.includes("team") || header.includes("cycle name") || header.includes("project")) && header.includes("id")) {
    return {
      source: "linear",
      rows: table.map((row) => ({
        summary: one(row, "title"),
        type: /bug/i.test(one(row, "labels")) ? "bug" : "task",
        status: statusFor(workspace, one(row, "status")),
        priority: priorityFor(one(row, "priority")),
        assignee: one(row, "assignee"),
        points: one(row, "estimate"),
        labels: one(row, "labels").split(",").map((label) => label.trim()).filter(Boolean).join(";"),
        due: dayOf(one(row, "due date")),
        description: from("linear", one(row, "id"), one(row, "description")),
      })),
    };
  }
  if (!header.includes("summary")) invalid("The first row needs a “summary” column, or use a Jira or Linear CSV export.");
  return {
    source: "hermione",
    rows: table.map((row) => {
      const record = Object.fromEntries(header.map((name, i) => [name, row[i] ?? ""]));
      if (record.status) record.status = statusFor(workspace, record.status);
      if (record.due) record.due = dayOf(record.due);
      return record;
    }),
  };
}

type TrelloBoard = { cards?: { name?: string; desc?: string; idList?: string; closed?: boolean; due?: string | null; dueComplete?: boolean; idLabels?: string[]; shortUrl?: string; idMembers?: string[] }[]; lists?: { id: string; name: string; closed?: boolean }[]; labels?: { id: string; name?: string; color?: string }[]; members?: { id: string; fullName?: string; username?: string }[] };
type GithubIssue = { title?: string; body?: string | null; state?: string; number?: number; html_url?: string; url?: string; labels?: (string | { name?: string })[]; assignee?: { login?: string } | null; assignees?: { login?: string }[]; pull_request?: unknown; milestone?: { due_on?: string | null } | null };

function fromJson(workspace: Workspace, value: unknown): { source: ImportSource; rows: ImportRow[] } {
  if (value && typeof value === "object" && !Array.isArray(value) && Array.isArray((value as TrelloBoard).cards) && Array.isArray((value as TrelloBoard).lists)) {
    const board = value as TrelloBoard;
    const lists = new Map((board.lists ?? []).map((list) => [list.id, list.name]));
    const labels = new Map((board.labels ?? []).map((label) => [label.id, label.name || label.color || ""]));
    const members = new Map((board.members ?? []).map((member) => [member.id, member.username || member.fullName || ""]));
    return {
      source: "trello",
      rows: (board.cards ?? [])
        .filter((card) => !card.closed)
        .map((card) => {
          const list = lists.get(card.idList ?? "") ?? "";
          return {
            summary: card.name ?? "",
            type: "task",
            status: statusFor(workspace, list, Boolean(card.dueComplete)),
            priority: "medium",
            assignee: members.get(card.idMembers?.[0] ?? "") ?? "",
            labels: (card.idLabels ?? []).map((id) => labels.get(id)).filter(Boolean).join(";"),
            due: dayOf(card.due),
            description: from("trello", card.shortUrl ?? "", card.desc ?? ""),
          };
        }),
    };
  }
  const list = Array.isArray(value) ? value : value && typeof value === "object" && Array.isArray((value as { issues?: unknown }).issues) ? (value as { issues: unknown[] }).issues : null;
  if (list && list.every((item) => item && typeof item === "object" && "title" in item)) {
    return {
      source: "github",
      rows: (list as GithubIssue[])
        .filter((issue) => !issue.pull_request)
        .map((issue) => {
          const names = (issue.labels ?? []).map((label) => (typeof label === "string" ? label : label.name ?? "")).filter(Boolean);
          return {
            summary: issue.title ?? "",
            type: names.some((name) => /bug/i.test(name)) ? "bug" : names.some((name) => /enhancement|feature/i.test(name)) ? "story" : "task",
            status: statusFor(workspace, issue.state ?? "", (issue.state ?? "").toLowerCase() === "closed"),
            priority: priorityFor(names.map((name) => /priority[:/ ]\s*(\w+)/i.exec(name)?.[1]).find(Boolean) ?? ""),
            assignee: issue.assignee?.login ?? issue.assignees?.[0]?.login ?? "",
            labels: names.join(";"),
            due: dayOf(issue.milestone?.due_on),
            description: from("github", issue.html_url ?? (issue.number ? `#${issue.number}` : ""), issue.body ?? ""),
          };
        }),
    };
  }
  return invalid("That JSON isn't a Trello board export or a list of GitHub issues.");
}

export function importRowsFrom(workspace: Workspace, fileName: string, text: string): { source: ImportSource; rows: ImportRow[] } {
  const trimmed = text.trimStart();
  if (/\.json$/i.test(fileName) || trimmed.startsWith("{") || trimmed.startsWith("[")) {
    let value: unknown;
    try {
      value = JSON.parse(trimmed);
    } catch {
      invalid("That file isn't valid JSON.");
    }
    return fromJson(workspace, value);
  }
  return fromCsv(workspace, text);
}

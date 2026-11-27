import { currentMember, localDay } from "@hermione/core";
import type { Workspace } from "@hermione/domain";
import { dueItems } from "./due";
import { unreadCount } from "./inbox";

/** The daily digest (C43): one short note about the day, or null when there's nothing to say. */
export function digestText(workspace: Workspace, today = localDay()): { title: string; body: string } | null {
  const me = currentMember(workspace);
  const due = dueItems([workspace], today);
  const overdue = due.filter((item) => item.overdue).length;
  const today_ = due.length - overdue;
  const unread = me ? unreadCount(workspace, me.user.id) : 0;
  const done = new Set(workspace.workflow.statuses.filter((status) => status.category === "done").map((status) => status.id));
  const sprintLeft = workspace.sprint ? workspace.issues.filter((issue) => issue.sprintId === workspace.sprint!.id && !done.has(issue.statusId) && !issue.archived).length : 0;
  const parts = [
    today_ ? `${today_} due today` : "",
    overdue ? `${overdue} overdue` : "",
    unread ? `${unread} unread in your inbox` : "",
    workspace.sprint && sprintLeft ? `${sprintLeft} open in ${workspace.sprint.name}` : "",
  ].filter(Boolean);
  if (!parts.length) return null;
  const sentence = parts.length === 1 ? parts[0]! : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
  return { title: `${workspace.project.name}: your day`, body: `${sentence[0]!.toUpperCase()}${sentence.slice(1)}.` };
}

const STORE = "hermione.digest";
export type DigestSetting = { on: boolean; hour: number; lastSent?: string };

export function readDigest(): DigestSetting {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) ?? "{}") as Partial<DigestSetting>;
    return { on: saved.on === true, hour: Number.isInteger(saved.hour) && saved.hour! >= 0 && saved.hour! <= 23 ? saved.hour! : 9, ...(typeof saved.lastSent === "string" ? { lastSent: saved.lastSent } : {}) };
  } catch {
    return { on: false, hour: 9 };
  }
}

export function writeDigest(setting: DigestSetting) {
  try {
    localStorage.setItem(STORE, JSON.stringify(setting));
  } catch {}
}

/** True when today's digest is due: on, past the chosen hour, and not sent today. */
export function digestDue(setting: DigestSetting, now = new Date()): boolean {
  return setting.on && now.getHours() >= setting.hour && setting.lastSent !== localDay(now);
}

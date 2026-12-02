/**
 * The single-key shortcuts and "G then …" chords (C41), and the person's own
 * changes to them, kept on this device. A binding is one key ("c") or two
 * keys pressed one after the other ("g b").
 */

export type KeyAction = { id: string; label: string; group: "Go to" | "Anywhere"; keys: string; path?: string; event?: string };

export const keyActions: KeyAction[] = [
  { id: "go-home", label: "Home", group: "Go to", keys: "g h", path: "" },
  { id: "go-my-day", label: "My day", group: "Go to", keys: "g d", path: "my-day" },
  { id: "go-inbox", label: "Inbox", group: "Go to", keys: "g n", path: "inbox" },
  { id: "go-epics", label: "Epics", group: "Go to", keys: "g k", path: "epics" },
  { id: "go-board", label: "Board", group: "Go to", keys: "g b", path: "board" },
  { id: "go-backlog", label: "Backlog", group: "Go to", keys: "g l", path: "backlog" },
  { id: "go-issues", label: "Issues", group: "Go to", keys: "g i", path: "issues" },
  { id: "go-sprints", label: "Sprints", group: "Go to", keys: "g s", path: "sprints" },
  { id: "go-roadmap", label: "Roadmap", group: "Go to", keys: "g r", path: "roadmap" },
  { id: "go-calendar", label: "Calendar", group: "Go to", keys: "g c", path: "calendar" },
  { id: "go-workload", label: "Workload", group: "Go to", keys: "g w", path: "workload" },
  { id: "go-goals", label: "Goals", group: "Go to", keys: "g o", path: "goals" },
  { id: "go-reports", label: "Reports", group: "Go to", keys: "g t", path: "reports" },
  { id: "go-releases", label: "Releases", group: "Go to", keys: "g e", path: "releases" },
  { id: "go-pages", label: "Pages", group: "Go to", keys: "g p", path: "pages" },
  { id: "go-settings", label: "Settings", group: "Go to", keys: "g ,", path: "settings" },
  { id: "new-issue", label: "Create an issue", group: "Anywhere", keys: "c", path: "issues/new" },
  { id: "search", label: "Search", group: "Anywhere", keys: "/", event: "hermione:palette" },
  { id: "sidebar", label: "Collapse or expand the sidebar", group: "Anywhere", keys: "[", event: "hermione:toggle-sidebar" },
  { id: "help", label: "Keyboard shortcuts", group: "Anywhere", keys: "?", event: "hermione:shortcuts" },
];

const STORE = "hermione.shortcuts";

/** Keys as they are stored: lower case, one space between the two of a chord. */
export function normalizeKeys(keys: string): string {
  return keys.trim().toLowerCase().split(/\s+/).filter(Boolean).slice(0, 2).join(" ");
}

export function savedKeymap(): Record<string, string> {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORE) ?? "{}") as Record<string, unknown>;
    return Object.fromEntries(Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
  } catch {
    return {};
  }
}

export function saveKeymap(map: Record<string, string>) {
  try {
    if (Object.keys(map).length) localStorage.setItem(STORE, JSON.stringify(map));
    else localStorage.removeItem(STORE);
  } catch {}
  window.dispatchEvent(new Event("hermione:keymap"));
}

/** Each action with the keys it answers to now; "" when turned off. */
export function keymap(saved = savedKeymap()): (KeyAction & { custom: boolean })[] {
  return keyActions.map((action) => (action.id in saved ? { ...action, keys: normalizeKeys(saved[action.id]!), custom: true } : { ...action, custom: false }));
}

/** Why these keys can't be used for this action, or null when they can. */
export function keyProblem(id: string, keys: string, map = keymap()): string | null {
  const wanted = normalizeKeys(keys);
  if (!wanted) return null;
  if (wanted.split(" ").some((key) => key.length !== 1 && key !== "escape")) return "Use letters, digits or symbols.";
  for (const other of map) {
    if (other.id === id || !other.keys) continue;
    if (other.keys === wanted) return `Already used by “${other.label}”.`;
    // "g" alone would swallow every "g …" chord, and the other way round.
    const [first] = wanted.split(" ");
    if ((wanted.length === 1 && other.keys.startsWith(`${wanted} `)) || (other.keys.length === 1 && first === other.keys && wanted.includes(" "))) return `Clashes with “${other.label}” (${other.keys}).`;
  }
  return null;
}

/** How keys are shown: "G then B". */
export const keyLabel = (keys: string) => keys.split(" ").map((key) => (key.length === 1 ? key.toUpperCase() : key)).join(" then ");

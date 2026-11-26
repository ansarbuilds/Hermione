#!/usr/bin/env node
// Add (or remove) a 5,000-issue project to a Hermione data folder, to test speed.
//   node scripts/perf-seed.mjs <data-folder> [count]   adds "perf-test"
//   node scripts/perf-seed.mjs <data-folder> --remove
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync, copyFileSync } from "node:fs";
import path from "node:path";

const [dir, arg] = process.argv.slice(2);
if (!dir) {
  console.error("Usage: node scripts/perf-seed.mjs <data-folder> [count|--remove]");
  process.exit(1);
}
const file = path.join(dir, "workspace.json");
const store = JSON.parse(readFileSync(file, "utf8"));
const slug = "perf-test";
if (arg === "--remove") {
  delete store.workspaces[slug];
  store.order = store.order.filter((s) => s !== slug);
  store.revision += 1;
  writeFileSync(file, JSON.stringify(store, null, 2));
  console.log("Removed perf-test.");
  process.exit(0);
}
copyFileSync(file, `${file}.before-perf`);
const count = Number(arg) || 5000;
const now = new Date().toISOString();
const users = Array.from({ length: 12 }, (_, i) => ({ id: randomUUID(), name: `Person ${i + 1}`, handle: `person${i + 1}`, email: "" }));
const statuses = [
  { id: randomUUID(), key: "todo", name: "To do", category: "todo", position: 0 },
  { id: randomUUID(), key: "in_progress", name: "In progress", category: "in_progress", position: 1 },
  { id: randomUUID(), key: "in_review", name: "In review", category: "in_progress", position: 2 },
  { id: randomUUID(), key: "done", name: "Done", category: "done", position: 3 },
];
const sprintId = randomUUID();
const types = ["story", "task", "bug", "story", "task"];
const priorities = ["highest", "high", "medium", "medium", "low", "lowest"];
const words = "sign in export search board sprint page billing invoice report filter label theme mobile offline sync upload avatar email digest webhook import calendar".split(" ");
const issues = Array.from({ length: count }, (_, i) => {
  const n = i + 1;
  const pick = (list) => list[(n * 7919) % list.length];
  return {
    id: randomUUID(),
    number: n,
    key: `PERF-${n}`,
    summary: `${words[n % words.length]} ${words[(n * 3) % words.length]} ${words[(n * 5) % words.length]} #${n}`,
    description: n % 3 ? "" : "Some longer description text that explains the problem in a few sentences.",
    type: pick(types),
    priority: pick(priorities),
    statusId: statuses[n % 4].id,
    assigneeId: n % 5 ? users[n % users.length].id : null,
    reporterId: users[0].id,
    sprintId: n <= 60 ? sprintId : null,
    parentId: null,
    labels: [words[n % 7]],
    storyPoints: [1, 2, 3, 5, 8][n % 5],
    dueOn: null,
    rank: n,
    createdAt: now,
    updatedAt: now,
    comments: [],
    activity: [],
    watcherIds: [],
  };
});
store.workspaces[slug] = {
  id: randomUUID(),
  slug,
  name: "Perf test",
  project: { id: randomUUID(), key: "PERF", name: "Perf test", description: "", type: "software" },
  workflow: { id: randomUUID(), name: "Software default", statuses },
  users,
  memberships: users.map((u, i) => ({ userId: u.id, orgRole: i ? "member" : "owner", projectRole: i ? "member" : "admin" })),
  sprint: null,
  sprints: [{ id: sprintId, name: "Sprint 9", goal: "", state: "active", startsOn: now.slice(0, 10), endsOn: new Date(Date.now() + 12 * 864e5).toISOString().slice(0, 10) }],
  issues,
  space: { id: randomUUID(), key: "PERFDOCS", name: "Perf handbook", description: "" },
  pages: [],
};
if (!store.order.includes(slug)) store.order.push(slug);
store.revision += 1;
writeFileSync(file, JSON.stringify(store, null, 2));
console.log(`Added perf-test with ${count} issues. File is ${(JSON.stringify(store).length / 1e6).toFixed(1)} MB.`);

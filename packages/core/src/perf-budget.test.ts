// Performance budgets (Q6): a 5,000-issue workspace stays quick in the core
// paths every screen uses. Budgets are several times what a MacBook Air takes,
// so CI's slower machines pass, but a change that makes one of these
// quadratic fails. Browser-side budgets (start, board drag) are in the e2e suite.
import assert from "node:assert/strict";
import test from "node:test";
import { demoWorkspace, normalizeWorkspace, type Issue, type Workspace } from "@hermione/domain";
import { createLibrary, MemoryStore } from "./index";
import { backlinks } from "./backlinks";
import { cumulativeFlow, flowTimes } from "./reports";
import { todayFor } from "./today";

const COUNT = 5000;

function big(): Workspace {
  const base = structuredClone(demoWorkspace);
  const template = base.issues[0]!;
  const issues: Issue[] = [];
  for (let i = 0; i < COUNT; i += 1) {
    const status = base.workflow.statuses[i % base.workflow.statuses.length]!;
    issues.push({
      ...structuredClone(template),
      id: `perf-${i}`,
      key: `${base.project.key}-${1000 + i}`,
      number: 1000 + i,
      summary: `Performance issue ${i} mentions ${base.project.key}-${1000 + ((i * 7) % COUNT)}`,
      statusId: status.id,
      rank: `a${String(i).padStart(6, "0")}`,
      createdAt: new Date(Date.UTC(2026, 6, 1) + i * 3_600_000).toISOString(),
      updatedAt: new Date(Date.UTC(2026, 9, 1) + i * 60_000).toISOString(),
    });
  }
  return { ...base, issues: [...base.issues, ...issues] };
}

function time(label: string, budgetMs: number, run: () => unknown) {
  run(); // warm up
  const start = performance.now();
  run();
  const took = performance.now() - start;
  assert.ok(took < budgetMs, `${label} took ${took.toFixed(1)} ms; the budget is ${budgetMs} ms`);
  return took;
}

test("reading and checking a 5,000-issue workspace", () => {
  const workspace = big();
  const text = JSON.stringify(workspace);
  time("parse + normalise", 600, () => normalizeWorkspace(JSON.parse(text)));
  time("save as JSON", 300, () => JSON.stringify(workspace));
});

test("the screens' own work on 5,000 issues", () => {
  const workspace = normalizeWorkspace(big());
  const me = workspace.users[0]?.id ?? null;
  time("My day", 150, () => todayFor(workspace, me, "2026-11-27"));
  time("Reports, 90 days", 800, () => {
    cumulativeFlow(workspace, "2026-08-29", "2026-11-27");
    flowTimes(workspace, "2026-08-29", "2026-11-27");
  });
  time("Linked from", 400, () => backlinks(workspace, { issueKey: `${workspace.project.key}-1500` }));
});

test("one change on a 5,000-issue workspace saves quickly", async () => {
  const store = new MemoryStore();
  const library = createLibrary(store);
  await library.mutateWorkspace("hermione", (draft) => {
    Object.assign(draft, big());
  });
  const target = (await library.readWorkspace("hermione"))!.issues.at(-1)!;
  await library.commit("hermione", { type: "issue.update", issueIds: [target.id], fields: { priority: "high" } });
  const start = performance.now();
  await library.commit("hermione", { type: "issue.update", issueIds: [target.id], fields: { priority: "low" } });
  const took = performance.now() - start;
  assert.ok(took < 1500, `a save took ${took.toFixed(1)} ms; the budget is 1500 ms`);
});

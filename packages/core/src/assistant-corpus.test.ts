import assert from "node:assert/strict";
import { test } from "node:test";
import { interpret, interpretParts, NEW_ISSUE, type EngineContext, type ToolCall } from "./assistant/index";

/**
 * What people actually type, pinned to what the built-in engine must do with it
 * (audit, 2026-11-28). Each row: the request, the tool its first call must use
 * ("none" when it must not act and the fallback should answer), and the
 * arguments that matter. Add a row for every gap found, so none comes back.
 */

const statuses = ["To do", "In progress", "In review", "Done"];
const ctx: EngineContext = { currentKey: null, statuses };
const onIssue: EngineContext = { currentKey: "AB-5", statuses };
const onPage: EngineContext = { currentKey: null, statuses, currentPage: "How we work" };

type Row = [said: string, tool: string, args?: Record<string, unknown>, context?: EngineContext];

const rows: Row[] = [
  // Creating.
  ["create a task to update the docs", "create_issue", { summary: "Update the docs", type: "task" }],
  ["new bug: login broken on firefox", "create_issue", { summary: "Login broken on firefox", type: "bug" }],
  ["add a story for dark mode support", "create_issue", { summary: "Dark mode support", type: "story" }],
  ["log a bug that the export crashes", "create_issue", { summary: "The export crashes", type: "bug" }],
  ["I need a ticket for the API rate limits", "create_issue", { summary: "The API rate limits" }],
  ["make an epic called Payments v2", "create_issue", { summary: "Payments v2", type: "epic" }],
  ["add a subtask to AB-3: write tests", "create_issue", { summary: "Write tests", type: "subtask", parent: "AB-3" }],
  ["create 3 tasks: design, build, test", "create_issue", { summary: "Design", type: "task" }],
  ["remind me to call the vendor friday", "create_issue", { summary: "Call the vendor", assignee: "me" }],
  ["todo: renew the SSL cert", "create_issue", { summary: "Renew the SSL cert" }],
  ["can you add 'fix typo on homepage' to the backlog", "create_issue", { summary: "Fix typo on homepage", sprint: "backlog" }],
  ["break AB-1 into subtasks: design, build and test", "create_issue", { summary: "Design", type: "subtask", parent: "AB-1" }],
  ["clone AB-5", "clone_issue", { key: "AB-5" }],
  ["duplicate AB-5", "clone_issue", { key: "AB-5" }],
  ["create a bug: login fails on Safari, high priority, assigned to @noah, 3 points, label auth", "create_issue", { summary: "Login fails on Safari", type: "bug", priority: "high", assignee: "noah", points: 3, labels: ["auth"] }],
  ["there's a bug where the board doesn't load", "create_issue", { type: "bug" }],
  ["open a ticket for the broken footer", "create_issue", { summary: "The broken footer" }],

  // Changing one issue.
  ["move AB-5 to in progress", "update_issues", { keys: ["AB-5"], status: "In progress" }],
  ["AB-5 is done", "update_issues", { status: "Done" }],
  ["I finished AB-3", "update_issues", { keys: ["AB-3"], status: "Done" }],
  ["start working on AB-5", "update_issues", { status: "In progress" }],
  ["put AB-2 in review", "update_issues", { status: "In review" }],
  ["reopen AB-4", "update_issues", { status: "To do" }],
  ["assign AB-5 to me", "update_issues", { assignee: "me" }],
  ["give AB-5 to Mohamed", "update_issues", { assignee: "Mohamed" }],
  ["unassign AB-5", "update_issues", { assignee: "nobody" }],
  ["I'll take AB-6", "update_issues", { keys: ["AB-6"], assignee: "me" }],
  ["set AB-5 priority to high", "update_issues", { priority: "high" }],
  ["AB-5 is urgent", "update_issues", { priority: "highest" }],
  ["lower the priority of AB-5", "update_issues", { priority: "lower" }],
  ["bump the priority on AB-5", "update_issues", { priority: "higher" }],
  ["estimate AB-5 at 3 points", "update_issues", { points: 3 }],
  ["AB-5 is due next friday", "update_issues", { keys: ["AB-5"] }],
  ["push AB-5's deadline by a week", "update_issues", { due_shift_days: 7 }],
  ["delay AB-5 by 3 days", "update_issues", { due_shift_days: 3 }],
  ["remove the due date from AB-5", "update_issues", { due: "" }],
  ["clear the due date on AB-5", "update_issues", { due: "" }],
  ["rename AB-5 to Sign-in fails offline", "update_issues", { summary: "Sign-in fails offline" }],
  ["change the description of AB-5 to: steps to reproduce", "update_issues", { description: "steps to reproduce" }],
  ["delete the description of AB-5", "update_issues", { description: "" }],
  ["add label frontend to AB-5", "update_issues", { add_labels: ["frontend"] }],
  ["tag AB-5 with urgent", "update_issues", { add_labels: ["urgent"] }],
  ["remove label frontend from AB-5", "update_issues", { remove_labels: ["frontend"] }],
  ["remove all labels from AB-5", "update_issues", { remove_labels: ["*"] }],
  ["convert AB-5 into a bug", "update_issues", { type: "bug" }],
  ["move AB-5 to the next sprint", "update_issues", { sprint: "next" }],
  ["add AB-6 to the current sprint", "update_issues", { keys: ["AB-6"], sprint: "current" }],
  ["put HER-6 in the current sprint", "update_issues", { sprint: "current" }],
  ["remove AB-5 from the sprint", "update_issues", { sprint: "backlog" }],
  ["make AB-7 a child of AB-1", "update_issues", { keys: ["AB-7"], parent: "AB-1" }],
  ["move AB-7 under AB-1", "update_issues", { keys: ["AB-7"], parent: "AB-1" }],
  ["set the start date of AB-5 to monday", "update_issues", { keys: ["AB-5"] }],
  ["add AB-5 to release 1.0", "update_issues", { release: "1.0" }],
  ["remove me from AB-5", "update_issues", { assignee: "nobody" }],
  ["mark AB-2, AB-3 and AB-5 as done", "update_issues", { keys: ["AB-2", "AB-3", "AB-5"], status: "Done" }],
  ["assign HER-2 and HER-4 to @priya", "update_issues", { keys: ["HER-2", "HER-4"], assignee: "priya" }],
  ["AB-1 counts towards Launch in Q1", "update_issues", { goal: "Launch in Q1" }],

  // Other things to an issue.
  ["log 2 hours on AB-5", "log_work", { key: "AB-5", time: "2h" }],
  ["spent 1h 30m on AB-5", "log_work", { time: "1h 30m" }],
  ["watch AB-5", "watch_issue", { key: "AB-5", on: true }],
  ["stop watching AB-5", "watch_issue", { on: false }],
  ["vote for AB-5", "vote_issue", { on: true }],
  ["unarchive AB-4", "unarchive_issues", { keys: ["AB-4"] }],
  ["unlink AB-1 from AB-2", "unlink_issues", { key: "AB-1", other: "AB-2" }],
  ["move AB-5 to the top of the backlog", "rank_issue", { key: "AB-5", position: "top" }],
  ["put AB-5 above AB-2", "rank_issue", { before: "AB-2" }],
  ["comment on AB-5: works on my machine", "comment", { key: "AB-5", text: "works on my machine" }],
  ["reply to AB-5 saying fixed in main", "comment", { key: "AB-5", text: "fixed in main" }],
  ["@mention Mohamed on AB-5 to review", "comment", { key: "AB-5" }],
  ["ping @sam on AB-5 about the logs", "comment", { key: "AB-5" }],
  ["delete my last comment on AB-5", "delete_comment", { key: "AB-5" }],
  ["AB-1 blocks AB-2", "link_issues", { link: "blocks" }],
  ["AB-3 is blocked by AB-7", "link_issues", { link: "is_blocked_by" }],
  ["AB-5 is a duplicate of AB-2", "link_issues", { link: "duplicates" }],
  ["link AB-3 to AB-4", "link_issues", { link: "relates" }],
  ["accept AB-9", "triage_issues", { decision: "accept" }],
  ["decline everything in triage", "triage_issues", { all: true, decision: "decline" }],

  // Many at once.
  ["move all bugs in review to done", "update_issues", { query: 'type:bug status:"in review"', status: "Done" }],
  ["move everything in review to done", "update_issues", { status: "Done" }],
  ["close all bugs in review", "update_issues", { status: "Done" }],
  ["close all my issues", "update_issues", { status: "Done" }],
  ["assign all unassigned bugs to me", "update_issues", { query: "type:bug is:unassigned", assignee: "me" }],
  ["assign every bug to Mohamed", "update_issues", { query: "type:bug", assignee: "Mohamed" }],
  ["mark all my tasks as done", "update_issues", { query: "type:task assignee:me", status: "Done" }],
  ["make all bugs high priority", "update_issues", { query: "type:bug", priority: "high" }],
  ["set all tasks to low priority", "update_issues", { priority: "low" }],
  ["move all done issues to the backlog", "update_issues", { query: "is:done", sprint: "backlog" }],
  ["move all unfinished work to the next sprint", "update_issues", { query: "is:open", sprint: "next" }],
  ["label all bugs with qa", "update_issues", { add_labels: ["qa"] }],
  ["delete all done issues", "delete_issues", { query: "is:done" }],
  ["delete everything that's done", "delete_issues", { query: "is:done" }],
  ["delete all bugs", "delete_issues", { query: "type:bug" }],
  ["remove every task assigned to me", "delete_issues", { query: "type:task assignee:me" }],
  ["delete AB-2 and AB-3", "delete_issues", { keys: ["AB-2", "AB-3"] }],
  ["delete AB-5", "delete_issues", { keys: ["AB-5"] }],
  ["archive AB-5", "archive_issues", { keys: ["AB-5"] }],
  ["archive all closed bugs", "archive_issues", { query: "type:bug is:done" }],
  ["archive everything that's done", "archive_issues", { query: "is:done" }],
  ["delete all issues", "delete_issues", { query: "all" }],

  // Clearing and restoring.
  ["can you clear everything? delete all in this project i am gonna start fresh", "clear_project", {}],
  ["delete all in this project i am gonna start fresh", "clear_project", {}, onIssue],
  ["i am done with AB-5", "update_issues", { keys: ["AB-5"], status: "Done" }],
  ["delete everything", "clear_project"],
  ["start over", "clear_project"],
  ["wipe the project", "clear_project"],
  ["delete all pages", "clear_project", { parts: ["pages"] }],
  ["restore AB-5", "restore_from_trash", { keys: ["AB-5"] }],
  ["restore everything", "restore_from_trash", { all: true }],
  ["bring back the page called Onboarding", "restore_from_trash", { pages: ["Onboarding"] }],

  // Asking about work.
  ["what am I working on?", "search_issues", { assignee: "me" }],
  ["what's assigned to me", "search_issues", { assignee: "me" }],
  ["what should I work on next?", "summarize", { scope: "next" }],
  ["what's on my plate today", "summarize", { scope: "today" }],
  ["what's overdue?", "search_issues", { query: "is:late" }],
  ["what's due this week?", "search_issues", { query: "due<7d" }],
  ["any bugs?", "search_issues", { query: "type:bug" }],
  ["show me high priority issues", "search_issues", { query: "priority:high" }],
  ["how many issues are open?", "search_issues", { query: "is:open" }],
  ["who is working on what?", "summarize", { scope: "people" }],
  ["what's blocked?", "search_issues", { blocked: true }],
  ["what's in progress", "search_issues", { query: "status:\"in progress\"" }],
  ["list everything in review", "search_issues", { query: 'status:"in review"' }],
  ["find issues about login", "search_issues"],
  ["search for password", "search_issues", { text: "password", include_pages: true }],
  ["which issues have no assignee?", "search_issues", { query: "is:unassigned" }],
  ["what's in the backlog?", "search_issues", { query: "sprint:none" }],
  ["what did I finish this week?", "search_issues", { query: "assignee:me is:done updated<7d" }],
  ["what's Mohamed working on?", "search_issues", { query: "assignee:mohamed status:progress" }],
  ["show issues labelled frontend", "search_issues", { query: "label:frontend" }],
  ["show bugs labelled web", "search_issues", { query: "type:bug label:web" }],
  ["are we going to finish the sprint on time?", "summarize", { scope: "sprint" }],
  ["how's the project doing?", "summarize", { scope: "project" }],
  ["give me a standup summary", "summarize", { scope: "sprint" }],
  ["what's the velocity?", "summarize", { scope: "velocity" }],
  ["what's the sprint goal?", "summarize", { scope: "sprint" }],
  ["how many points are left in the sprint?", "summarize", { scope: "sprint" }],
  ["what's in the current sprint", "search_issues", { query: "sprint:current" }],
  ["what's the status of AB-5?", "issue_details", { key: "AB-5" }],
  ["who's assigned to AB-5?", "issue_details", { key: "AB-5" }],
  ["when is AB-5 due?", "issue_details", { key: "AB-5" }],
  ["what's blocking AB-5?", "issue_details"],
  ["what are the subtasks of AB-1?", "issue_details", { key: "AB-1" }],
  ["show me the comments on AB-5", "issue_details"],
  ["tell me about AB-5", "issue_details"],
  ["find duplicates of AB-5", "similar_issues", { key: "AB-5" }],
  ["what changed today?", "catch_up", { days: 1 }],
  ["anything new on AB-5?", "catch_up", { key: "AB-5" }],

  // Sprints.
  ["create a sprint", "create_sprint"],
  ["new 1 week sprint called Polish", "create_sprint", { name: "Polish", weeks: 1 }],
  ["start sprint 2", "start_sprint", { sprint: "Sprint 2" }],
  ["start the next sprint", "start_sprint", { sprint: "next" }],
  ["end the sprint", "complete_sprint"],
  ["rename the sprint to Launch", "update_sprint", { name: "Launch" }],
  ["set the sprint goal to ship sign-in", "update_sprint", { goal: "ship sign-in" }],
  ["extend the sprint by 3 days", "update_sprint", { extend_days: 3 }],
  ["delete the next sprint", "delete_sprint", { sprint: "next" }],
  ["plan the sprint", "plan_sprint"],
  ["plan the next sprint with 15 points", "plan_sprint", { sprint: "next", points: 15 }],

  // Releases and goals.
  ["create a release called 1.0", "create_release", { name: "1.0" }],
  ["mark 1.0 as released", "update_release", { released: true }],
  ["what's in the next release?", "summarize", { scope: "release" }],
  ["write release notes", "draft", { kind: "release_notes" }],
  ["create a goal: launch by Q1", "create_goal"],

  // Pages.
  ["write a page about our deploy process", "create_page", { title: "Deploy process" }],
  ["write a page about release checklist", "create_page", { title: "Release checklist" }],
  ["create meeting notes for today", "create_page"],
  ["add a section to How we work about code review", "update_page", { title: "How we work" }],
  ["rename the page Welcome to Start here", "update_page", { title: "Welcome", rename: "Start here" }],
  ["summarize the page How we work", "read_page", { title: "How we work" }],
  ["what does the How we work page say?", "read_page", { title: "How we work" }],
  ["summarize this page", "read_page", { title: "How we work" }, onPage],
  ["move Welcome under How we work", "move_page", { title: "Welcome", under: "How we work" }],
  ["archive the Welcome page", "archive_page", { title: "Welcome" }],
  ["make the page How we work private", "page_privacy", { private: true }],
  ["write a spec for AB-1", "draft", { kind: "spec", key: "AB-1" }],
  ["turn the How we work page into issues", "issues_from_page", { title: "How we work" }],
  ["comment on the Welcome page: looks good", "comment", { page: "Welcome", text: "looks good" }],
  ["find pages about onboarding", "search_pages", { text: "onboarding" }],
  ["what do our docs say about deploys", "search_pages", { text: "deploys" }],
  ["delete the page called Old notes", "delete_page", { title: "Old notes" }],
  ["open the Welcome page", "navigate", { page: "Welcome" }],

  // Getting around.
  ["open my day", "navigate", { view: "my-day" }],
  ["go to the calendar", "navigate", { view: "calendar" }],
  ["show the workload", "navigate", { view: "workload" }],
  ["open reports", "navigate", { view: "reports" }],
  ["show the burndown", "navigate", { view: "reports" }],
  ["go to goals", "navigate", { view: "goals" }],
  ["open triage", "navigate", { view: "triage" }],
  ["open the trash", "navigate", { view: "trash" }],
  ["open settings for automations", "navigate", { view: "settings", section: "automations" }],
  ["go to the board", "navigate", { view: "board" }],
  ["go to the backlog", "navigate", { view: "backlog" }],
  ["open HER-5", "navigate", { issue: "HER-5" }],

  // The project.
  ["rename the project to Ansar's App", "rename_project", { name: "Ansar's App" }],
  ["add a label called security", "create_label", { name: "security" }],
  ["delete the label frontend", "delete_label", { name: "frontend" }],
  ["set a WIP limit of 3 on in progress", "set_wip_limit", { status: "In progress", limit: 3 }],
  ["save my open bugs as a view called My bugs", "save_view", { name: "My bugs" }],
  ["create a recurring task every monday: weekly review", "create_recurring", { summary: "Weekly review", every: "week" }],

  // Look and feel.
  ["dark mode", "set_theme", { theme: "dark" }],
  ["switch to dark mode", "set_theme", { theme: "dark" }],
  ["turn off dark mode", "set_theme", { theme: "light" }],
  ["bigger font", "set_text_size", { size: "large" }],
  ["make the font much bigger", "set_text_size", { size: "larger" }],
  ["hide the sidebar", "toggle_sidebar"],
  ["make it purple", "set_accent", { accent: "violet" }],
  ["change the colour to purple", "set_accent", { accent: "violet" }],
  ["make it dark", "set_theme", { theme: "dark" }, onIssue],
  ["change it to red", "set_accent", { accent: "rose" }, onIssue],

  // "It" and "this".
  ["give it to me", "update_issues", { keys: ["AB-5"], assignee: "me" }, onIssue],
  ["close it", "update_issues", { keys: ["AB-5"], status: "Done" }, onIssue],
  ["what is this?", "issue_details", { key: "AB-5" }, onIssue],
  ["how is this going?", "issue_details", { key: "AB-5" }, onIssue],
  ["assign it to me and make it urgent", "update_issues", { keys: ["AB-5"], assignee: "me", priority: "highest" }, onIssue],
  ["move it to done", "update_issues", { keys: ["AB-9"], status: "Done" }, { ...ctx, lastKeys: ["AB-9"] }],

  // Typos.
  ["assing AB-5 to me", "update_issues", { assignee: "me" }],
  ["delte AB-5", "delete_issues", { keys: ["AB-5"] }],
  ["mvoe AB-5 to done", "update_issues", { status: "Done" }],

  // Must not act: questions, Settings, other things called "clear".
  ["hi", "none"],
  ["thanks", "none"],
  ["what can you do?", "none"],
  ["what is the meaning of life", "none"],
  ["invite priya@example.com", "none"],
  ["add a status called QA", "none"],
  ["when a bug is created assign it to me", "none"],
  ["empty the trash", "none"],
  ["export the project", "none"],
  ["clear my notifications", "none"],
  ["clear the chat", "none"],
  ["clear all filters", "none"],
  ["reset the board filters", "none"],
  ["delete this project permanently", "none"],
  ["start a new project", "none"],
  ["break AB-1 into subtasks", "none"],
  ["can I delete AB-5?", "none"],
  ["what happens if I delete everything?", "none"],
];

for (const [said, tool, args, context] of rows) {
  test(`“${said}” → ${tool}`, () => {
    const calls = interpret(said, context ?? ctx);
    if (tool === "none") {
      assert.equal(calls, null, `must not act, got ${JSON.stringify(calls)}`);
      return;
    }
    assert.ok(calls, "understood");
    assert.equal(calls[0]!.tool, tool, JSON.stringify(calls));
    for (const [name, value] of Object.entries(args ?? {})) assert.deepEqual(calls[0]!.args[name], value, `${name} in ${JSON.stringify(calls[0]!.args)}`);
  });
}

test("never deletes a whole issue when the sentence is about part of it", () => {
  for (const said of ["remove label frontend from AB-5", "remove me from AB-5", "delete the description of AB-5", "delete my last comment on AB-5", "remove the due date from AB-5", "remove all labels from AB-5", "remove the points from AB-5", "remove AB-5 from the release", "delete the attachment on AB-5"]) {
    const calls = interpret(said, ctx) ?? [];
    assert.ok(!calls.some((call) => call.tool === "delete_issues"), `${said} → ${JSON.stringify(calls)}`);
  }
});

test("questions never change anything", () => {
  const writes = new Set(["complete_sprint", "start_sprint", "delete_issues", "clear_project", "update_issues", "archive_issues", "create_issue", "delete_sprint"]);
  for (const said of ["are we going to finish the sprint on time?", "should we complete the sprint?", "can I delete AB-5?", "is AB-5 done?", "will the sprint end on friday?", "what happens if I delete everything?"]) {
    const calls = interpret(said, ctx) ?? [];
    assert.ok(!calls.some((call) => writes.has(call.tool)), `${said} → ${JSON.stringify(calls)}`);
  }
});

test("commas, full stops and question marks split requests", () => {
  assert.deepEqual(interpret("move AB-5 to done, assign AB-3 to me", ctx), [
    { tool: "update_issues", args: { keys: ["AB-5"], status: "Done" } },
    { tool: "update_issues", args: { keys: ["AB-3"], assignee: "me" } },
  ]);
  assert.equal(interpret("Move AB-5 to done. assign AB-3 to me", ctx)!.length, 2);
  assert.deepEqual(interpret("can you clear everything? delete all in this project", ctx), [{ tool: "clear_project", args: {} }], "said twice, done once");
});

test("“it” after creating something is the new issue", () => {
  assert.deepEqual(interpret("create a bug: crash on save and assign it to me", ctx), [{ tool: "create_issue", args: { summary: "Crash on save", type: "bug", assignee: "me" } }]);
  const calls = interpret("create a task: tidy up, then delete it", ctx)!;
  assert.equal(calls[1]!.tool, "delete_issues");
  assert.deepEqual(calls[1]!.args.keys, [NEW_ISSUE]);
});

test("a request with a part it can't read says which part", () => {
  const { calls, missed } = interpretParts("move AB-5 to done and then flibber the wotsits", ctx);
  assert.equal(calls.length, 1);
  assert.deepEqual(missed, ["flibber the wotsits"]);
});

test("follow-ups use what the last answer did", () => {
  const previous: ToolCall[] = [{ tool: "update_issues", args: { keys: ["AB-2"], status: "In review" } }];
  const after = { ...ctx, previous };
  assert.deepEqual(interpret("same for AB-6", after), [{ tool: "update_issues", args: { keys: ["AB-6"], status: "In review" } }]);
  assert.deepEqual(interpret("do the same for AB-6 and AB-7", after), [{ tool: "update_issues", args: { keys: ["AB-6", "AB-7"], status: "In review" } }]);
  assert.deepEqual(interpret("AB-8 too", after), [{ tool: "update_issues", args: { keys: ["AB-8"], status: "In review" } }]);
  const fixed = interpretParts("oops, I meant in progress", after);
  assert.equal(fixed.correction, true);
  assert.deepEqual(fixed.calls, [{ tool: "update_issues", args: { keys: ["AB-2"], status: "In progress" } }]);
  assert.deepEqual(interpretParts("no, AB-6", after).calls, [{ tool: "update_issues", args: { keys: ["AB-6"], status: "In review" } }]);
  assert.deepEqual(interpretParts("actually make it high priority", { ...ctx, previous: [{ tool: "create_issue", args: { summary: "X" } }] }).calls, [{ tool: "create_issue", args: { summary: "X", priority: "high" } }]);
});

test("a question after an answer is a question, never a correction", () => {
  const previous: ToolCall[] = [{ tool: "update_issues", args: { keys: ["AB-5"], status: "In review" } }];
  const after: EngineContext = { currentKey: null, statuses: [...statuses, "Blocked"], previous };
  for (const said of [
    "Actually, what's blocked?",
    "Sorry, what's in review?",
    "wait, what's done this week?",
    "No, I'm done for today",
    "actually never mind, show me what's in progress",
    "no thanks, that's done",
    "wait, high priority bugs?",
    "sorry, who's working on AB-6?",
    "no, thanks",
  ]) {
    const { calls, correction } = interpretParts(said, after);
    assert.equal(correction, false, said);
    assert.ok(!calls.some((call) => call.tool === "update_issues" && (call.args.keys as string[] | undefined)?.includes("AB-5")), `${said} → ${JSON.stringify(calls)}`);
  }
  // Real corrections still work.
  assert.deepEqual(interpretParts("oops, I meant in progress", after).calls, [{ tool: "update_issues", args: { keys: ["AB-5"], status: "In progress" } }]);
  assert.deepEqual(interpretParts("no, blocked", after).calls, [{ tool: "update_issues", args: { keys: ["AB-5"], status: "Blocked" } }]);
  assert.deepEqual(interpretParts("no, not AB-5, AB-6", after).calls, [{ tool: "update_issues", args: { keys: ["AB-6"], status: "In review" } }]);
  assert.equal(interpretParts("actually, make it @sam", { ...after, previous: [{ tool: "update_issues", args: { keys: ["AB-5"], assignee: "me" } }] }).calls[0]!.args.assignee, "sam");
  assert.equal(interpretParts("wait, friday", { ...after, previous: [{ tool: "update_issues", args: { keys: ["AB-5"], due: "2026-01-01" } }] }).correction, true);
});

test("narrow deletes are never the whole project, and never a delete of everything", () => {
  const never = (said: string, tools: string[]) => {
    const calls = interpretParts(said, ctx).calls;
    assert.ok(!calls.some((call) => tools.includes(call.tool) && (call.tool !== "delete_issues" || call.args.query === "all" || call.args.query === "type:bug" || call.args.query === "assignee:me")), `${said} → ${JSON.stringify(calls)}`);
    return calls;
  };
  never("remove everything from the sprint", ["clear_project", "delete_issues"]);
  never("delete the whole page called Notes", ["clear_project"]);
  never("can you clear the due dates on all bugs", ["clear_project", "delete_issues"]);
  never("remove all bugs from the current sprint", ["clear_project", "delete_issues"]);
  never("delete all my notes", ["clear_project", "delete_issues"]);
  assert.deepEqual(interpretParts("delete everything assigned to sam", ctx).calls, [{ tool: "delete_issues", args: { query: "assignee:sam" } }]);
  assert.deepEqual(interpretParts("remove all bugs from the current sprint", ctx).calls, [{ tool: "update_issues", args: { query: "type:bug sprint:current", sprint: "backlog" } }]);
  assert.deepEqual(interpretParts("can you clear the due dates on all bugs", ctx).calls, [{ tool: "update_issues", args: { query: "type:bug", due: "" } }]);
  assert.deepEqual(interpretParts("remove all comments on AB-5", ctx).calls, [{ tool: "delete_comment", args: { key: "AB-5", all: true } }]);
  // The real thing still works.
  assert.equal(interpretParts("clear the project and start fresh", ctx).calls[0]!.tool, "clear_project");
  assert.equal(interpretParts("delete everything in this project", ctx).calls[0]!.tool, "clear_project");
  assert.deepEqual(interpretParts("delete all done issues", ctx).calls, [{ tool: "delete_issues", args: { query: "is:done" } }]);
  assert.deepEqual(interpretParts("delete all issues", ctx).calls[0]!.tool, "delete_issues");
});

test("taking things out of the sprint touches only what's in it", () => {
  assert.deepEqual(interpretParts("remove everything from the sprint", ctx).calls, [{ tool: "update_issues", args: { query: "sprint:current", sprint: "backlog" } }]);
});

test("a model's due date gives way to the day the request names", async () => {
  const { pinDates } = await import("./assistant/index");
  const sunday = new Date(2026, 10, 29);
  const model: ToolCall[] = [{ tool: "create_issue", args: { summary: "Export button does nothing", due: "2026-12-03" } }];
  assert.equal(pinDates(model, "create a bug: export button does nothing, due friday", sunday)[0]!.args.due, "2026-12-04", "friday after Sunday Nov 29 is Dec 4");
  assert.equal(pinDates(model, "create a bug, due 2026-12-03", sunday)[0]!.args.due, "2026-12-03", "a date written out is kept");
  assert.equal(pinDates(model, "create a bug about the export", sunday)[0]!.args.due, "2026-12-03", "no day named: the model's stays");
  const two: ToolCall[] = [{ tool: "update_issues", args: { keys: ["AB-1"], due: "2026-12-01" } }, { tool: "update_issues", args: { keys: ["AB-2"], due: "2026-12-02" } }];
  assert.deepEqual(pinDates(two, "AB-1 due tuesday and AB-2 due wednesday", sunday), two, "several dates: left to the model");
});

test("a local model is shown the tool each request needs", async () => {
  // The app sends a local model only the tools a request's words point to (toolsFor);
  // these are real phrasings, so every one must still get its tool.
  const { toolsFor } = await import("./assistant/index");
  const missed = rows.filter(([said, tool]) => tool !== "none" && !toolsFor([said]).has(tool as never)).map(([said, tool]) => `${tool} ← ${said}`);
  assert.deepEqual(missed, []);
});

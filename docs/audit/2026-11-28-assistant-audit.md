# Assistant audit — 2026-11-28

How it was checked:

1. **Coverage**: the 72 change types in `packages/core/src/changes.ts` and the
   app's 20+ views, against the assistant's 26 tools.
2. **Understanding**: 169 realistic requests (Jira/Rovo style) run through the
   built-in engine (`interpret`), each with the expected result, plus 35
   follow-up, compound, typo and pronoun probes. **83/169 came out right**;
   several "right" ones had wrong arguments.
3. **Behaviour**: executor, undo, plans, model path and the chat UI, read in code
   and checked against the store.

Context that raises the stakes: this Mac has **no Hermione AI model installed**,
so the built-in engine answers everything. Every engine gap below is a gap the
user hits.

---

## P0 — does the wrong thing (data changes the person didn't ask for)

| # | Request | What happens |
|---|---|---|
| 1 | "remove label frontend from AB-5", "remove me from AB-5", "remove all labels from AB-5", "delete the description of AB-5", "delete my last comment on AB-5", "remove the due date from AB-5" | **Deletes the whole issue** (asks first, but the question is "Delete AB-5?") |
| 2 | "move AB-5 to done, assign AB-3 to me" (comma-joined) | Drops the move and **assigns both** to me |
| 3 | Undo under an older answer, after any later change | Undoes the **latest** change, not that answer's (`undo()` in `assistant.tsx` pops the newest N steps) |
| 4 | "set the start date of AB-5 to monday" | Moves AB-5 to **In progress** |
| 5 | "turn off dark mode" | Turns dark mode **on** |
| 6 | "open reports", "open triage", "open the trash", "open my day" | **Creates issues** called "Reports", "Triage"… (`open` is a create verb; unknown views fall through) |
| 7 | "add a status called QA", "add a label called security", "create a goal: …", "create a release called 1.0", "create a recurring task every monday: …", "make the page How we work private", "add a section to How we work…", "create meeting notes for today" | **Creates junk issues** with those words as the title |
| 8 | "add AB-6 to the current sprint" | **Creates a new sprint** |
| 9 | "are we going to finish the sprint on time?" | Offers to **complete the sprint** |
| 10 | "add a story for dark mode support" | Switches to dark mode instead of creating the story |
| 11 | "tag AB-5 with urgent" | Sets highest priority **and** adds a label called "AB-5" |
| 12 | "@mention Mohamed on AB-5 to review" | Moves AB-5 to In review and tries to assign "mention" |
| 13 | "show me high priority issues" | Filters to *my* issues ("show **me**") |
| 14 | "plan the next sprint" when none exists | Makes 2 saves but counts 1, so Undo leaves the new sprint behind |

## P1 — everyday requests that fail or give a useless answer

**Issue fields** — "I'll take AB-6", "lower the priority of AB-5", "push AB-5's
deadline by a week", "change the description of AB-5 to …", "make AB-7 a child
of AB-1", "add AB-5 to release 1.0", "move AB-5 to the top of the backlog",
start dates.

**Creating** — "I need a ticket for …", "todo: …", "remind me to … friday",
"add a subtask to AB-3: …", "create 3 tasks: design, build, test" (makes *one*
issue with that title), "break AB-1 into subtasks", "clone AB-5".
Titles come out wrong: "log a bug that the export crashes" → "That the export
crashes"; "add 'fix typo' to the backlog" → "Fix typo' to the backlog".

**Questions** — "what am I working on?", "what's on my plate today", "what's in
the backlog?", "what's Mohamed working on?", "what did I finish this week?",
"search for password", "who is working on what?", "who's assigned to AB-5?",
"when is AB-5 due?", "what are the subtasks of AB-1?", "show me the comments on
AB-5" (just opens it), "what's the velocity?", "what's the sprint goal?", "how
many points are left?", "how many issues are open?" (lists To do only), "what's
in the next release?", "find duplicates of AB-5".

**Answers that ignore the question** (search runs with no filter and lists
everything): "what's due this week?", "what's blocked?", "which issues have no
assignee?", "what should I work on next?" (unranked). "Any bugs?" includes
done ones.

**Sprints** — rename, set goal, extend, delete; "start sprint 2" ignores the
name.

**Bulk** — "move everything in review to done" (no noun after "everything").

**Pronouns** — with an issue open, "make it dark" / "change it to red" fail
("it" is taken as the issue); "how is this going?" gives the sprint, not the
issue. With no issue open, "delete it" / "move it to done" say "not sure"
instead of "which issue?".

**Compound** — "create a bug: crash on save and assign it to me" fails: no way
to refer to what was just created. If one part of a request isn't understood,
the whole request fails; nothing says "I did X, but not Y".

**Typos** — "assing AB-5 to me", "delte AB-5" fail.

**Follow-ups (built-in engine has no memory)** — "yes", "yes do it", "cancel"
while a confirmation is waiting; "oops, I meant in progress"; "no, AB-6";
"do the same for AB-6"; "undo"; "what did you just do?". The guide says
corrections work; that's only true with a model.

## P2 — no tool at all (the app can do it, the assistant can't)

- **Issues**: log work, watch, vote, unarchive, unlink, reorder, start date,
  release, parent, description, edit/delete a comment, react, triage
  accept/snooze/decline.
- **Pages (the Confluence half, Rovo's core)**: read or summarise a page, edit
  or append to it, rename, move, archive, make private, labels, comment on a
  page, page from a template, "write a spec for AB-1", "turn this page into
  issues". The assistant doesn't know **which page is open** (only issues are
  passed as context).
- **Releases**: create, mark released, delete, add issues.
- **Goals**: create, link epics.
- **Project**: rename project; labels; WIP limits; saved views. Statuses,
  people, automations and recurring can stay in Settings, but the assistant
  should say so instead of creating issues (see P0 #7).
- **Navigation**: my day, calendar, workload, goals, reports, triage,
  portfolio, trash, a page by name, a settings section by name.
- **Reports as answers**: velocity, cycle time, workload per person.

## P3 — intelligence and correctness under the hood

1. **The model can't read what it looked up.** Read tools (search, details,
   summarise) go straight to the user; the model never sees the results, so
   "which of my issues is most urgent?" or "summarise the open bugs" can't be
   answered. Rovo's main strength is this loop.
2. **Thin model context**: no labels, due dates, descriptions, parents,
   releases or page text; capped at 150 issues.
3. **Model not retrained** on the 7 new tools; no model installed here.
4. **"Today" is UTC** in 7 places (search, overdue, catch-up, drafts). In EST,
   after 7 pm, "overdue" and "due today" are a day off.
5. **Web routing**: with web answers on, "latest" sends questions like "what's
   the latest on AB-5" to the web instead of the project.
6. **Ambiguous names** ("assign to Sam" with two Sams) silently pick the first.

## P4 — keep it from coming back

1. Turn the 169-request corpus (plus probes) into a test that fails on any
   regression, and grow it with every gap found.
2. Feed the same corpus into `ml/generate_dataset.py`.
3. Fix the guide's claims (corrections) to match reality, per engine.

---

## Fixed (same day)

Everything above P3 #3 is fixed in code and covered by tests:

- **P0**: all 14. Removing part of an issue changes that part and never deletes
  the issue. Comma-joined requests split per clause. Undo under an answer undoes
  exactly that answer: each answer is folded into one undo entry, and Undo
  refuses if anything was saved since (`undoMarker` / `foldUndoSince` /
  `undoIfNewest`). "Open X" knows every view, page and Settings section. Things
  that only live in Settings say so instead of making issues. Questions never
  change anything.
- **P1**: issue fields, multi-create, subtasks, "remind me", titles, every
  question in the list, sprint edits, bulk "everything in review", pronouns (and
  "it" after a create), typos (edit distance 1, with real words protected),
  partial misses ("I did X, but didn't understand Y"), follow-ups ("same for",
  "X too", "oops, I meant…", "no, AB-6", yes/cancel, undo/redo, "what did you
  just do?") with the built-in engine too.
- **P2**: 28 new tools (54 total). Pages, releases, goals, labels, WIP limits,
  saved views, recurring, log work, watch, vote, rank, clone, triage,
  unarchive, unlink, delete comment. The open page is passed as context.
- **P3**: the model can call read tools and see their results (up to 4 rounds)
  before answering. The model context has due dates, labels, parents, sprints,
  releases, goals, labels and pages, up to 250 issues, open ones first. "Today"
  is the local day everywhere. Web routing ignores project questions and
  "latest" alone. Ambiguous names ask "which one?".
- **P4**: `assistant-corpus.test.ts` (240+ requests) fails on any regression;
  `generate_dataset.py` has generators for the new tools; the guide matches.

**Still open: P3 #3.** The Hermione AI model has to be retrained on the new
tools and the read-tool loop. That needs a training run (budget).

## Follow-up review (2026-11-28, before merge)

A review of the branch found four problems the corpus didn't cover. All are
fixed, with tests:

- **Questions read as corrections.** After an answer, "actually, what's
  blocked?" or "no, I'm done for today" became an update to the last issue, and
  took the last answer back first. A correction is now only a bare value (a
  status, priority, person, date, type or key); anything else is read as a new
  request with the "actually"/"sorry" dropped.
- **A correction undid before it was sure.** The last answer was taken back
  before the fix was checked, so a fix that needed a plan or an OK, or matched
  nothing, left neither. Now the undo runs only when the fix runs at once; if
  the fix fails, the last answer is redone. The chat marks the corrected answer
  undone.
- **Narrow deletes read as clearing the project.** "Remove everything from the
  sprint", "delete everything assigned to sam", "delete the page called Notes"
  and "clear the due dates on all bugs" no longer become `clear_project` or
  `delete_issues` on everything. A delete or archive by query never falls back
  to "all" unless the words say only "all issues".
- **Undo could fold in older history.** When the newest undo step predated
  markers, one answer's Undo also took back everything before it. Markers now
  fall back to the history depth, a history that can't be placed is never
  folded, and "undo only if newest" is checked and done in one step.

Smaller: web routing only treats this project's own keys as project talk (so
"gpt-4" can go to the web), `restore_from_trash` with nothing named asks instead
of restoring everything, page titles match exactly first, and "remove all
comments on X" deletes all of *your* comments rather than only the latest.

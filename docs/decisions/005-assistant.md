# 005 — How the assistant understands, acts and undoes

Status: accepted, November 2026.

## The problem

An audit of 169 everyday requests
([docs/audit/2026-11-28-assistant-audit.md](../audit/2026-11-28-assistant-audit.md))
found the built-in engine got 83 right. Worse, some wrong answers changed data:

- "remove label X from AB-5" asked to delete AB-5.
- "open reports" made an issue called Reports.
- Undo under an older answer undid the newest change.

Most people have no model installed, so the engine is what they get.

## Decisions

1. **Engine first, model second, same checks for both.** The built-in engine
   (`engine.ts`) answers what it can, offline, in milliseconds. If any part of
   a request is missed and a model is set up, the whole request goes to the
   model. Without a model, the understood part runs, and the reply names the
   part that was left out (`partlyUnderstood`). Whichever engine answers, its
   calls go through `resolveCalls`, `review` (plans and limits) and `execute`.
2. **Safety rules live in the engine, not in hope.**
   - A question never changes anything.
   - Removing part of an issue (a label, a person, a date) is an update, never
     `delete_issues`.
   - "This project" is never the issue on screen.
   - Things that live only in Settings get a pointer to Settings, never an
     issue with those words.

   Each rule has a corpus test.
3. **Requests are read clause by clause.** A request is split on sentence ends,
   on commas before a verb, and on "and" and "then". Each clause is interpreted
   on its own, then the results are merged: two updates to the same key become
   one, and "assign it to me" after a create updates the new issue (`NEW_ISSUE`).
4. **Bulk changes are filter queries.** "All bugs in review" becomes
   `query: "type:bug status:\"In review\""`. `resolveCalls` turns it into the
   exact keys before anything is shown, so a plan lists the keys and an empty
   match says so instead of doing nothing silently.
5. **One answer, one undo entry.** Before running, the server takes
   `undoMarker`. Afterwards, `foldUndoSince` folds every save the answer made
   into one entry named `Assistant: “…”`. Undo under the answer calls
   `undoIfNewest`. It undoes only when that entry is still on top, and
   otherwise says "later" and points to History. A correction ("oops, I meant
   in progress") uses the same check before redoing.
6. **The chat remembers one answer back.** The client sends the last answer's
   calls and undo marker with each request (`previous`). That is what makes
   "same for AB-6", "AB-7 too", "no, AB-6" and "what did you just do?" work
   without a model. "Yes", "cancel", "undo" and "redo" are handled in the panel
   itself, against the confirmation or plan on screen.
7. **The model may look before it answers.** `askModel` takes a `readTool`. The
   model may call read tools (search, details, read a page, summaries) for up to
   4 rounds and sees their results. Writes still come back as calls for the
   checks in decision 1. An empty reply falls back to what it looked up.
8. **Dates are the local day.** `localDay()` replaces UTC everywhere "today"
   matters (overdue, due today, drafts, catch-up).

## Keeping it from coming back

`packages/core/src/assistant-corpus.test.ts` holds 240+ real requests, each with
the expected tool and arguments, plus property tests (never delete a part,
questions never change anything). A gap found in use becomes a row there first.
The same phrasings feed `ml/generate_dataset.py`, so the model learns what the
engine knows.

## Cost

The engine is larger (about 1,000 lines of rules), and each rule needs a test.
That is the price of a good answer with no model at all.

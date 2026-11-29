---
title: The assistant
description: ⌘J, what you can ask, every tool it can use, plans and undo, and how it decides between the built-in engine and a model.
---

# The assistant

Press **⌘J** (or the sparkle button, bottom right) and type what you want, the
way you'd tell a teammate. Hermione makes the change and tells you what it did,
with **Undo** under every answer.

![The assistant creating an issue](../screenshots/full/assistant-create-light.webp)

It works offline, out of the box. Nothing you type is sent anywhere unless you
turn on web answers, and even then only the search words go.

## What you can ask

| Say | It does |
| --- | --- |
| `create a bug: export button does nothing, high priority, for @noah due friday` | One issue with the type, priority, assignee and due date set |
| `move HER-5 to done and assign HER-2 to me` | Two changes, one Undo |
| `make it urgent` (with an issue open) | "it" and "this" mean the issue on screen |
| `plan the next sprint with 20 points` | Fills the next sprint from the top of the backlog until 20 points |
| `start the next sprint` · `complete the sprint, move the rest to the backlog` | Runs the sprint; completing asks first |
| `what's assigned to me?` · `overdue bugs` | Lists matching issues |
| `how is the sprint going?` | A summary: points done, what's late, what's at risk |
| `catch me up on HER-3` · `what happened this week?` | The changes and comments since, in a few lines |
| `draft a retro for the last sprint` · `draft release notes` · `write a status update` | A new page written from the project's real data |
| `write a page called Release checklist` | A new page |
| `comment on HER-4: shipped in 0.3` | A comment |
| `tell me about HER-5` | Everything about one issue: description, people, subtasks, links, latest comments |
| `move all bugs in review to done` · `assign all unassigned bugs to me` · `make all overdue issues urgent` | One change to every issue that matches, shown as a plan first |
| `show bugs labelled web` · `what's in the current sprint?` | Lists matching issues, using the [filter words](issues.md) |
| `HER-1 blocks HER-2` · `HER-5 is a duplicate of HER-2` · `link HER-3 to HER-4` | Links two issues |
| `what do our docs say about deploys?` · `find pages about onboarding` | Finds pages, with the lines that match |
| `archive HER-7 and HER-8` · `archive everything that's done` | Archives them, after asking |
| `delete HER-7` · `delete all done issues` · `delete the page called Old notes` | Moves them to the Trash, after asking |
| `clear the project` · `delete everything, I want to start fresh` | Empties the project, after asking: every issue and page to the Trash, sprints and releases removed. One Undo brings it all back |
| `restore HER-7` · `restore the page called Old notes` · `restore everything from the Trash` | Brings deleted issues and pages back. A page title matches exactly first |
| `remove the label web from HER-5` · `remove me from HER-5` · `remove the due date from HER-5` | Changes just that part. Removing part of an issue never deletes the issue |
| `push HER-5's deadline by a week` · `lower the priority of HER-5` · `make HER-7 a subtask of HER-1` · `add HER-5 to release 1.0` | Changes one field |
| `create 3 tasks: design, build, test` · `add a subtask to HER-3: write tests` · `remind me to send the invoice friday` | Several issues, a subtask, or a task for you with a date |
| `create a bug: crash on save and assign it to me` | "it" means the issue just made |
| `log 2h on HER-5` · `watch HER-5` · `clone HER-5` · `move HER-5 to the top of the backlog` · `find duplicates of HER-5` | Time, watching, copying, ranking, look-alikes |
| `what should I work on next?` · `what's on my plate today` · `who's working on what?` · `what's the velocity?` · `what's in the 1.0 release?` | Ranked answers from the real data |
| `set the sprint goal to ship sign-in` · `extend the sprint by 3 days` · `start Sprint 4` | Changes the sprint |
| `create a release called 1.0` · `create a goal: double signups` · `add a label called security` · `set a WIP limit of 3 on in progress` | Releases, goals, labels, column limits |
| `summarise this page` · `add a section to How we work about code review` · `turn this page into tasks` · `write a spec for HER-1` · `make the page Salaries private` | The page on screen, or any page by name |
| `switch to dark mode` · `turn off dark mode` · `make the text bigger` · `use violet` | Changes the app |
| `go to the roadmap` · `open HER-12` · `open reports` · `open my day` · `open How we work` · `open settings for automations` · `open the trash` | Takes you there |

### Follow-ups

The assistant remembers its last answer, with either engine:

- `same for HER-6` or `HER-7 too` repeats it on another issue.
- `oops, I meant in progress` or `no, HER-6` takes the last answer back and does
  the corrected one, as long as nothing else changed in between. Only a bare
  value counts as a correction (a status, priority, person, date, type or key):
  `actually, what's blocked?` is a new question and changes nothing. If the
  corrected version needs your OK first, the last answer stays until you give
  it, and if the fix fails, the last answer is put back.
- `yes` / `do it` answers a question it's waiting on; `no` / `cancel` drops it.
- `undo` takes back its last answer; `redo` puts it back.
- `what did you just do?` lists its last steps.

When a sentence has several parts and one of them isn't understood, it does the
rest and says which part it left out, instead of failing the whole request.

Some things live only in Settings: statuses, people, automations, custom fields,
emptying the Trash. Ask for one and it tells you where, and doesn't make an issue
with those words.

## Plans before big changes

When one request would change more than five things, or a model proposes more
than one change, Hermione shows the plan first: every step in words, each with a
tick box. Untick what you don't want, then **Apply**, or **Cancel**.

![A plan before applying](../screenshots/full/assistant-plan-light.webp)

A change to "all" of something (`move all bugs in review to done`) is worked out
into the exact issues it matches before you see it, so the plan lists them by key.

Some things always ask first, whatever their size: archiving or deleting issues,
deleting a page, clearing the project, and completing a sprint. One request can
never be more than 25 changes. Nothing is deleted for good: deleted issues and
pages stay in **Settings → Trash** for 30 days.

## Undo

Every answer that changed something has **Undo this** (or **Undo these 6
changes**). Each answer is one step in the undo history, named after what you
said (`Assistant: “move all bugs in review to done”`), so **⌘Z** and **⇧⌘H**
treat it as one thing too.

Undo under an answer takes back exactly that answer. If you or the assistant
changed something since, it won't undo the newer change by mistake: it says so,
and you can step back in **History** (**⇧⌘H**). Everything also shows in each
issue's **History**. Fields the assistant set
carry a small mark with the sentence that set them.

## How it understands you

The assistant has two engines, and uses them in order.

```mermaid
flowchart TB
  A[Your sentence] --> B{Built-in engine understands it?}
  B -->|yes| C[Tool calls]
  B -->|no| D{A model is set up?}
  D -->|yes| E[Model on this Mac] --> C
  D -->|no| F[Says what it can't do and where to go, or asks you to rephrase]
  C --> G{More than 5 changes, or several from a model?}
  G -->|yes| H[Plan: tick, Apply]
  G -->|no| I[Runs, with Undo]
  H --> I
```

1. **The built-in engine** reads common sentences with hand-written rules: issue
   keys, statuses by meaning ("finished", "shipped", "wip"), priorities ("p1",
   "urgent", "blocker"), people ("me", "@noah", "Priya"), dates ("friday", "end of
   the week", "in 3 days", "dec 3"), points, labels and sprints. It answers in
   milliseconds, offline, with no model at all. This is what you get by default.
2. **A model**, if one is set up, for anything the engine can't place: vague
   requests, long sentences with several things in them, questions. It sees the
   same tools and a short description of the project, and answers with tool
   calls. It can look things up first (search, issue details, a page's text)
   and read the results before it answers, so "which of my issues is most
   urgent?" gets a real answer. Choose one in **Settings → Assistant**:
   - **Hermione AI** (Pro): Hermione's own model, trained for exactly these tools,
     downloaded once and run on your Mac. See [Hermione AI models](models.md).
   - **Your own model**: any OpenAI-compatible server, such as llama.cpp, Ollama,
     LM Studio or vLLM, usually on your Mac.

Whichever engine answers, the same checks run before anything changes: the
workflow's rules, the limits above, and confirmation for archiving, deleting,
clearing and completing.

When the assistant can't do something, it says so and tells you where to go:
"invite a teammate" points to **Settings → People**, "delete this project
permanently" to **Settings → Project**, "email the team" to mentioning them in a
comment. Only a sentence it truly can't read gets "I'm not sure what to do with
that", with examples.

## Every tool

The assistant can do exactly these things and nothing else. The list is one file
in the code (`packages/core/src/assistant/tools.ts`); the built-in engine, the
model and the training data all use it.

| Tool | Kind | Does |
| --- | --- | --- |
| `navigate` | view | Opens a view (home, my day, board, backlog, issues, sprints, roadmap, calendar, workload, goals, reports, releases, triage, pages, inbox, settings, trash), an issue, a page, or a section of Settings |
| `set_theme` | view | Light, dark, or follow the system |
| `set_accent` | view | The accent colour |
| `set_density` | view | Compact or comfortable |
| `set_text_size` | view | Small, normal, large, larger |
| `toggle_sidebar` | view | Collapses or expands the sidebar |
| `search_issues` | read | Finds issues by text, status, assignee, priority, type, overdue, blocked, release, or any filter query; open issues first, by priority |
| `issue_details` | read | Everything about one issue |
| `similar_issues` | read | Issues that look like one issue: possible duplicates |
| `search_pages` | read | Finds pages by their words, with the matching lines |
| `read_page` | read | A page's text, for summarising or answering from it |
| `summarize` | read | The sprint, your work, today, what to do next, who's on what, velocity, a release, or the project |
| `catch_up` | read | What changed lately on one issue or the whole project |
| `create_issue` | change | One issue with any of its fields, parent and description |
| `clone_issue` | change | Copies an issue |
| `update_issues` | change | Changes fields on issues by key, or on every issue a filter query matches: status, assignee, priority (or one step higher/lower), points, due date (or shift it), start date, type, sprint, labels, summary, description, parent, release, goal |
| `rank_issue` | change | Moves an issue to the top or bottom, or above another |
| `link_issues` · `unlink_issues` | change | Links two issues (blocks, is blocked by, relates to, duplicates), or removes the link |
| `comment` | change | Adds a comment to an issue or a page; @names become real mentions |
| `delete_comment` | change, asks first | Deletes your latest comment on an issue, or all of yours (`all`); never anyone else's |
| `log_work` | change | Logs time on an issue |
| `watch_issue` · `vote_issue` | change | Watches or votes for an issue, or stops |
| `triage_issues` | change | Accepts, snoozes or declines captured issues |
| `unarchive_issues` | change | Brings archived issues back |
| `create_sprint` | change | Plans a new sprint, with a goal and a length |
| `plan_sprint` | change | Fills a sprint by keys, or by priority up to a points budget |
| `start_sprint` | change | Starts the next planned sprint |
| `complete_sprint` | change, asks first | Completes the active sprint, sending unfinished work to the backlog or the next sprint |
| `update_sprint` | change | Renames a sprint, sets its goal, or moves its end date |
| `delete_sprint` | change, asks first | Deletes a planned sprint; its issues go to the backlog |
| `create_release` · `update_release` | change | Makes a release, or renames, dates or ships one |
| `delete_release` | change, asks first | Deletes a release |
| `create_goal` | change | Makes a goal for a quarter |
| `create_page` | change | Writes a new page, optionally under another; “create meeting notes” starts one with today's date |
| `update_page` | change | Adds a section to a page, replaces its text, or renames it |
| `move_page` · `archive_page` · `page_privacy` | change | Moves a page under another, archives it, or makes it private or shared |
| `issues_from_page` | change, asks first | Turns a page's open checklist items and bullets into issues |
| `draft` | change | Writes a retro, release notes, a status update, or a spec for an issue from the project's real data |
| `archive_issues` | change, asks first | Archives issues by key or query (they can be restored) |
| `delete_issues` | change, asks first | Moves issues to the Trash, by key or query |
| `delete_page` | change, asks first | Moves a page to the Trash |
| `restore_from_trash` | change | Brings issues or pages back from the Trash, by key, page title, or everything with `all` |
| `clear_project` | change, asks first | Starts the project fresh: issues and pages to the Trash, sprints and releases removed, as one Undo |
| `rename_project` | change | Renames the project or changes its description |
| `create_label` · `delete_label` | change (delete asks first) | Makes or deletes a label |
| `set_wip_limit` | change | Limits how many issues a column can hold |
| `save_view` | change | Saves a filter as a view |
| `create_recurring` | change | An issue that comes back every day, week or month |
| `web_search` | web | Hermione AI + Web only: searches the web |
| `read_web_page` | web | Hermione AI + Web only: reads a page it found |

## Web answers

With **Hermione AI + Web** (Pro) and web answers on, you can ask about things
outside your project: "what changed in React 19.3?", "what's the Postgres
default for max_connections?". The model decides what to search for; the app
runs the search on your own SearXNG server or Brave Search, reads up to a few
pages, and the model answers on your Mac, naming its sources.

What leaves your Mac: the search words and the addresses of the pages it reads.
Never your project. The model is trained never to put project details in a
search, and only `https://` pages on the public internet are read; local and
private network addresses are refused.

## Teach it your way of working

Turn on **Keep examples to improve the model** in **Settings → Assistant** and the
requests the assistant got right (the ones you kept, where every step worked) are
saved on your Mac in the same format as the training data. Under **Recent
actions**, download them as `hermione-training.jsonl`, ready for [training your
own model](train-your-own.md).

## When it doesn't understand

It says so, with examples of what it can do. If it understood part of what you
said, it does that part and names the part it skipped. Rephrase with an issue key and a
plain verb ("move HER-3 to done"), or set up Hermione AI or your own model for
looser language.

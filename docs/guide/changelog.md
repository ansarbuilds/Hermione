---
title: Changelog
description: What changed in each release, newest first.
---

# Changelog

The same notes appear in the app once, right after each update.

## 0.4.3 · December 2026

- **The backlog is on the board.** Everything no sprint has claimed sits under
  the board, ranked. Tick the issues you want and **Move to** your sprint. The
  Backlog tab is gone; old links land on the board.
- **Cards open to their details.** Click anywhere on a card for its side panel:
  status, people, the description and the latest comments.
- **A board with no sprint.** If no sprint is running, the board is a kanban of
  every open issue instead of an empty page. Archived issues stay in the panel,
  dimmed, and saved backlog views are still there.
- **A quieter sidebar.** Goals has its own icon. Calendar, Workload, Goals,
  Reports and Releases sit under More.

## 0.4.2 · December 2026

- **The backlog is on the board.** Everything no sprint has claimed sits under
  the board, ranked, with what you'd do next first. Tick the issues you want and
  **Move to** your sprint. The Backlog tab is gone; old links land on the board.
- **Cards open to their details.** Click anywhere on a card for its side panel:
  status, people, the description and the latest comments, with a link to the
  full issue.

## 0.4.1 · December 2026

- **Pro and version polish.** **Get Pro** in Settings → Plan now opens the
  public Pro guide rather than internal repository notes, and the bundled MCP
  bridge reports the current app version.

## 0.4.0 · December 2026

- **A smarter Hermione AI.** Both models were retrained on every tool the
  assistant has. Hermione AI gets 96% of test requests exactly right (up from
  93%), and Hermione AI + Web 97% (up from 91%). After updating, download the
  new version in Settings → Assistant; the old file can be removed.
- **A new look, and make it yours.** A calmer, Mac-like interface: warm stone
  and ink with one accent, no gradients or glows, and motion that feels
  physical: menus grow from the pointer, the sidebar highlight slides, the
  Ask panel rises from a small pill. Pick from six themes, any colour, the
  type and the corners, or put your own picture behind it all. Save your mix
  as a theme and share it as a file. See [Appearance](settings.md#appearance).
- **Use Hermione from Claude Code, Delta, Antigravity and other AI apps.** They
  can find, create and change issues, sprints and pages, or ask Hermione's
  assistant, with their own model: no API key, nothing new to pay for.
  Changes show at once, Undo takes them back, and deleting still asks you
  first. See [Use Hermione from AI apps](ai-apps.md).
- **An assistant that gets what you mean.** It understands far more everyday
  requests with no model at all: several things in one sentence, typos, "it"
  for the issue you just made, and follow-ups like "same for HER-6" or "oops, I
  meant in progress". If it only gets part of a request, it does that part and
  tells you what it skipped.
- **28 new things it can do.** Edit and summarise pages, turn a page into
  tasks, write a spec, create releases and goals, add labels, set column
  limits, log time, watch, rank, clone and triage issues, change the sprint
  goal or length, and open any view, page or Settings section.
- **Safer changes.** Removing a label or a date never deletes the issue.
  Questions never change anything, even after "actually" or "sorry". "Remove
  everything from the sprint" moves it to the backlog, "delete everything
  assigned to sam" deletes only Sam's issues, and neither is ever read as
  clearing the whole project. Things that live in Settings get a pointer
  there instead of a stray issue.
- **Undo that undoes the right thing.** Each answer is one step in History,
  named after what you asked. Undo under an older answer won't take back a newer
  change by mistake. Type "undo" or "redo" in the chat too.
- **Start fresh.** "Clear the project" empties it into the Trash, after asking,
  and one Undo brings it all back.
- **Dates you can trust.** "Due friday" lands on Friday with a model too: the
  model is told the weekday and the week ahead, and a day you name is checked
  by the app's own date reader.
- **Smarter with a model.** Hermione AI or your own model can look things up
  before answering, and sees the page you have open.
- **Dates in your time zone.** "Overdue" and "due today" follow your local
  day, not UTC.

## 0.3.0 · November 2026

- **Hermione AI on your Mac.** Pro can download Hermione's own model and run the
  assistant without the internet. Pause and resume big downloads any time.
- **Web answers.** Hermione AI + Web can look things up for you. Only the search
  words leave your Mac.
- **A tidier Settings.** Sections for you, your plan, the assistant, each
  project, privacy and this Mac.
- **Examples in one click.** Empty lists offer realistic examples to try things
  out. One Undo removes them.
- **Copy diagnostics.** Settings → About builds a short report for bug reports,
  without any of your project text.
- **Find it from Spotlight.** Issues and pages show up in macOS search and open
  straight in Hermione. Turn it off in Settings → Privacy.
- **Visual editing and diagrams.** Every page has a Visual tab, and mermaid
  flowcharts and sequence diagrams are drawn right in the page.
- **Reports, goals and all projects.** Cycle time, cumulative flow, quarterly
  goals with linked epics, and one page with every project's progress.
- **Move in and move out.** Import from Jira, Linear, Trello or GitHub. Export
  everything as Markdown, or a page as a PDF.
- **Rules that do the busywork.** Workflow rules decide what an issue needs
  before it moves; automations set priority, assign or label for you.

Under the hood: the Mac app now bundles `llama-server` (llama.cpp `b12823`) with
only the libraries it links, so the download is about 20 MB.

## 0.2.0 · November 2026

- **A fresh look.** New colours, type and motion, with light and dark themes and
  your choice of accent.
- **Welcome.** A short setup that asks your name and what you do, then picks a
  starting project.

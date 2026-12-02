---
title: Introduction
description: What Hermione is, who it's for, and a five-minute first session.
---

# Hermione

Hermione is a project workspace that lives on your Mac. Issues, a kanban board, a
backlog, sprints, a roadmap, releases and a handbook of pages, in one window,
saved to one file you own. There is no account, no server and no subscription to
use it. It is free and open source under Apache-2.0.

Press **⌘J** and say what you want, "create a bug for @priya due friday" or "plan
the next sprint with 20 points", and Hermione makes the change, shows you the plan
first when there's more than one step, and lets you undo it. A small model trained
for exactly this job can run on your Mac to understand more; it gets 96% of
requests exactly right and never sends your work anywhere.

![The sprint board](../screenshots/full/board-light.webp)

## Who it's for

- **One person running a real project.** A thesis, a side project, a freelance
  client, a product you're building alone, tracked with the same tools a team
  would use, without signing up for one.
- **Small teams that want their plan on their own machines.** Sync between
  devices is being built (end-to-end encrypted, through a relay you can host
  yourself); today each workspace lives on one Mac.
- **Anyone who wants AI help without sending their work to a cloud.** The
  assistant works offline. The optional model runs locally.

## What's in it

| Plan the work | Write it down | Find your way | Keep it safe |
| --- | --- | --- | --- |
| [Board](planning.md#board), [backlog](planning.md#backlog), [sprints](planning.md#sprints) with burndown and velocity | [Pages](pages.md) with templates, version history and comments | [⌘K search](getting-around.md#search) across issues, pages and comments | One file on your Mac, [backed up daily](your-data.md) |
| [Roadmap](planning.md#roadmap), [releases](planning.md#releases), [goals](reports-and-goals.md#goals) | A Markdown editor with a [Visual tab](pages.md#visual-editing) | [Keyboard shortcuts](keyboard.md) for everything | [Undo](your-data.md#undo) any change, 30-day [Trash](your-data.md#trash) |
| [Issues](issues.md) with every field editable in place | [Mermaid diagrams](pages.md#diagrams) drawn in the page | [Inbox](getting-around.md#inbox), [My day](getting-around.md#my-day), [Spotlight](getting-around.md#spotlight) | [Import](your-data.md#import) from Jira, Linear, Trello, GitHub |
| [Workflow rules and automations](settings.md#workflow) | [Live issue lists](pages.md#live-issue-lists) and [backlinks](pages.md#backlinks) | [The assistant, ⌘J](assistant.md) | [Export](your-data.md#export) to Markdown, CSV or JSON |

## Your first five minutes

1. **[Install it](install.md)** and open it. Hermione asks your name, what you do,
   and how it should look, then opens a sample project called **Hermione** with a
   sprint already running, so there is something to click.
2. **Open the board** (**G** then **B**). Drag a card from *To do* to *In
   progress*. Press **⌘Z** to put it back.
3. **Open an issue.** Click any card for a side panel, or **⌘-click** for the full
   page. Change the priority, add a comment with an **@mention**.
4. **Press ⌘J** and type `create a task: write the launch post, due friday, for me`.
   The issue appears. Press **Undo this** to take it back.
5. **Press ⌘K** and type a word from any issue or page.
6. When you're ready for your own work, **Settings → Your data → Reset the
   sample**, or start a **New project** from the project card at the top of the
   sidebar.

## How these docs are organised

- **Using Hermione:** [Planning](planning.md), [Issues](issues.md),
  [Pages](pages.md), [Reports and goals](reports-and-goals.md),
  [Getting around](getting-around.md), [Keyboard](keyboard.md),
  [Settings](settings.md), [Your data](your-data.md).
- **AI:** [The assistant](assistant.md), [Use Hermione from AI apps](ai-apps.md),
  [Hermione AI models](models.md), [Train your own](train-your-own.md).
- **Under the hood:** [Architecture](architecture.md), [Privacy and
  security](privacy-and-security.md).
- **Help:** [Hermione Pro](pro.md), [FAQ and troubleshooting](faq.md),
  [What's new](changelog.md).

Hermione rebuilds the familiar shapes of tools like Jira and Confluence, in its own
original code. It is not affiliated with Atlassian; those names are theirs.

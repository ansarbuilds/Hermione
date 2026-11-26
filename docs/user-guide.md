# Using Hermione

A quick tour. Press **?** anywhere for every keyboard shortcut.

## Projects

Each project has a key (like `WEB`) that prefixes its issues (`WEB-1`, `WEB-2`).
Switch projects from the card at the top of the sidebar; start one at
**New project**. **Settings** holds the workflow, people, labels, custom fields
and your data.

## Home and Inbox

**Home** shows your open issues, the running sprint, what's due this week,
recent pages and activity, and a project overview. **Inbox** collects mentions
of you, comments on issues you watch, and work assigned to you.

## Board

The active sprint, one column per status.

- **Drag** a card to another column or position. Undo from the toast.
- **Keyboard:** focus a card, press **Space** to pick it up, arrows to move,
  **Space** to drop, **Esc** to put it back.
- **Click** a card for a side panel; **⌘-click** opens the full issue.
- **Add issue** at the bottom of any column.
- Filter by person, type or label, search, or group into swimlanes.
- Click a column's count to set a work-in-progress limit.

## Issues

Every field on an issue page edits in place; changes save immediately and appear
under **History**. Comments support Markdown and @mentions. Add child issues,
links (blocks, relates, duplicates), attachments and time logs. **Archive**
hides an issue; **Delete** removes it for good.

The **Issues** list sorts by any column, filters, saves views, and lets you
select rows to change several issues at once.

## Sprints, roadmap and releases

- **Backlog**: drag rows to rank them.
- **Sprints**: drag issues into a planned sprint, start it, and complete it;
  unfinished work moves to the backlog or the next sprint. Each sprint keeps a
  report, and the page shows the burndown and velocity.
- **Roadmap**: drag an epic's bar or its ends to plan dates.
- **Releases**: group issues that ship together and mark them released.

## Pages

A handbook beside the work. Start from a template, write in Markdown (type **/**
at the start of a line for blocks, **@** to mention someone), and see versions
under **History** to compare or restore. Select text to comment on a passage.
Drag pages in the tree to reorder or nest them.

## The assistant (⌘J)

Tell Hermione what to do in plain English:

| Say | It does |
| --- | --- |
| "Create a bug: login fails on Safari, high priority, for @priya, due friday" | Creates the issue with all those fields |
| "Move HER-5 to done and assign HER-2 to me" | Two changes, with one Undo |
| "Plan the next sprint with 20 points" | Picks the highest-priority backlog work that fits |
| "What's assigned to me?" · "How's the sprint going?" | Answers from your project |
| "Write a page called Release checklist" | Creates the page |
| "Switch to dark mode" · "Make the text bigger" | Changes the app |

Everything it does is in issue history and can be undone. It never uses the
internet. To give it more understanding, connect your own model under
**Settings → Assistant** ([how](ai-assistant.md)).

## Hermione Pro

Optional, under **Settings → Plan**. Paste your licence key and press
**Activate**; it's checked on your Mac. Then in **Settings → Assistant**:

- **Hermione AI**: click **Download model** once (about 1.3 GB). It runs on your
  Mac whenever the built-in engine can't handle a request.
- **Answer with the web**: ask things like "what changed in React 19.3?". Answers
  list what was searched and link the sources. Only the search words leave your
  Mac.

If Pro ends, everything you made stays. [More about Pro](pro.md).

## Search (⌘K)

Find any issue, page, comment or command by typing a key, a title, or words
from the text.

## Appearance

At the bottom of the sidebar: theme (Auto follows your Mac), accent colour or
any colour you pick, font, text size and density. **[** collapses the sidebar.

## Your data

Everything saves to one file on your machine, backed up daily. **⌘Z** undoes the
last change. Export, import CSV, restore backups or move the data folder under
**Settings → Your data**.

# Changelog

What each release added, newest first. Item numbers refer to [docs/plan.md](docs/plan.md).
This file is written by `node scripts/changelog.mjs`.

## Unreleased

- A new look and themes: six themes with light and dark sides, any accent, type and corners, your own picture behind glass, themes saved and shared as files; a calmer interface with no gradients or glows, and motion that travels and springs.
- AI apps: an MCP server (apps/mcp) lets Claude Code, Delta, Antigravity and other MCP clients use the assistant's tools and ask Hermione, through a private socket the desktop app serves; changes go through the app, show at once and are in Undo.
- Spotlight: issues and pages in macOS search, refreshed as the data changes, opening in Hermione when chosen; a Privacy setting turns it off. _(C15)_
- Visual editing: every Markdown editor gets a Visual tab that shows the text formatted and edits one block's Markdown in place, with the toolbar, / menu, mentions and files. _(C18)_
- Diagrams: ```mermaid flowcharts and sequence diagrams drawn as SVG by Hermione's own parser and layout, themed, with a spoken summary; other kinds keep their text. _(C33)_
- Accessibility, speed and screenshot checks, Ctrl shortcuts off a Mac, a changelog and a privacy policy draft. _(Q1, Q2, Q6, Q7, G2, H6, H9)_
- Security review, restore drill and licence checks. _(Q4, Q5, Q8)_
- French (Canada) and i18n groundwork: a Language choice in Appearance that follows macOS by default, set before first paint, with the app frame translated. _(C44)_
- Daily digest (opt-in): once a day after a chosen hour, one notification with what's due, late, unread and left in the sprint; worked out on the device. _(C43)_
- High contrast: an Appearance choice that also follows macOS Increase contrast, with solid surfaces and AAA text; text panels are near-solid in every theme, and reduced transparency drops the glass. _(C42)_
- Shortcut editor: change, turn off or reset any single-key shortcut or G-then chord, with clash checks; chords for every page. _(C41)_
- Reports: cycle and lead time, cumulative flow and created vs resolved, from each issue's history, over 14 to 180 days. _(C40)_
- Import from Jira and Linear CSV, Trello board JSON and GitHub issues JSON, with statuses matched by meaning. _(C37)_
- Export everything as a zip of Markdown: pages as nested notes, issues with their fields as frontmatter, links as [[wiki links]]. _(C38)_
- Export a page as a Markdown file, or print it to save as PDF; the desktop window opens the Mac print dialog through a new print_page command. _(C36)_
- Page labels and private pages: label pages and filter the list by label; an author can make a page only they see. _(C35)_
- Custom page templates: save any page as a template; the gallery shows the team's own first and can remove them. _(C34)_
- Live issue lists in pages: a /issues line with filter words shows the matching issues, kept current. _(C31)_
- Backlinks: issues and pages show what links to them, from text, page links and comments. _(C32)_
- Board multi-select: Shift-click, ⌘-click or X picks cards; move, assign, prioritise or trash them together, and dragging one takes the rest. _(C20)_
- Right-click menus on cards, rows and pages: status, priority, assign, copy, archive and Trash, from the mouse or Shift+F10. _(C19)_
- Automation rules: when an issue is created or moved, set priority, assign, label, move, add to the sprint or close its children. _(C27)_
- Workflow rules: which statuses an issue can come from, and what it needs before moving in. _(C26)_
- Goals: quarterly goals with linked epics and progress from their issues. _(C28)_
- All projects: a portfolio page with each project's open, overdue and sprint progress. _(C29)_
- Project icons, colours, archive and restore. _(C30)_
- Undo history: the last 30 changes in plain words, jump back (or forward) to any. _(C25)_
- Trash: deleted issues and pages are kept 30 days and can be restored. _(C24)_
- Reactions on comments and votes on issues. _(C23)_
- Reorder child issues, and turn a to-do line in a description into a child issue. _(C21)_
- Start/stop timer for time tracking, logged on the issue when stopped. _(C22)_
- Every setting, appearance choice and common action searchable in ⌘K. _(C17)_
- ⌘K search filters (issues, pages, commands, views; Tab, > and /) and recent commands. _(C16)_
- My day: pick today's issues and work down a short list, with suggestions for what's late, due or in progress. _(C14)_
- Workload view: open points per person per sprint, flagged above what they usually finish. _(C13)_
- Dependencies on the roadmap: arrows between epics and a warning when one starts before what it waits on. _(C12)_
- Calendar view by due date. _(C11)_
- Group the issue list by status, assignee, priority, parent, label or sprint. _(C10)_
- Saved views on the board and the backlog. _(C9)_
- Filter language for issue lists. _(C8)_
- Menu bar item with a Today window: your work and quick add. _(C3)_
- Paste screenshots and drop files into issue comments and descriptions. _(C4)_
- Capture and triage: quick add shorthand, Triage, templates, duplicate warning, recurring issues. _(C1, C2, C5, C6, C7)_
- Auto-triage suggestions on new issues (D12); model manager marked done. _(D16)_
- Assistant: plans before many changes, AI sparkle, drafts, catch-up, action log and training export. _(D6, D7, D9, D10, D14, D17)_

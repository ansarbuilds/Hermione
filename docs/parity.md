# Capability parity

This is the inventory of workflows to rebuild. Status means:

- **landed** — usable in the app, saved to the local workspace file
- **partial** — usable, with the limits noted
- **schema** — the Postgres table exists, and the app does not use it
- **planned** — not built

Jira and Confluence name the category. The Hermione column is our behavior.

## Work tracking

| Workflow | Hermione | Status |
| --- | --- | --- |
| Projects with a key and a type | Several projects, each with its own key; switcher in the sidebar; start a blank one at `/new` | landed |
| Issue types: epic, story, task, bug, subtask | Type glyphs everywhere | landed |
| Summary, description, priority, points, labels, assignee, reporter | Edited in place on the issue page | landed |
| Parent hierarchy | Child issues as a checklist with progress; epics roll up on the roadmap | landed |
| Comments | Add, edit, delete own; Markdown, @mentions, issue-key chips | landed |
| Watchers | Watch and unwatch; reporter, assignee and commenters watch automatically | landed |
| Attachments | Up to 15 MB each, stored beside the workspace; images preview | landed |
| Work logs and time tracking | Log time, original estimate, remaining | landed |
| Issue links: blocks, duplicates, relates | Kept on both issues | landed |
| Votes | Upvote issues and react to comments | landed |
| Activity history | Every field change, comment, link, log and attachment | landed |
| Statuses and categories | Add, rename, recategorise, reorder, remove in Settings | landed |
| Named transitions, conditions, validators | Workflow rules restrict allowed source statuses and required fields | landed |
| Kanban columns | One per status, collapsible | landed |
| Move a card | Drag between and within columns, keyboard moves, status menu, undo | landed |
| WIP limits | Set per column; the column turns red when over | landed |
| Swimlanes | By assignee or epic | landed |
| Quick filters | Board: people, type, label, only mine, search. Lists: text, type, status, priority, assignee, label | landed |
| Saved filters | Named views on the issue list | landed |
| Backlog | Ranked by dragging; bulk move into a sprint | landed |
| Sprints | Plan, start, complete with carry-over; one active at a time | landed |
| Story points | | landed |
| Velocity and burndown | Charts with table views; burndown from status history | landed |
| Sprint report | Committed, completed, carried over | landed |
| Roadmap | Epics on a timeline; drag dates | landed |
| Releases and fix versions | Progress per release, mark released | landed |
| Components | Labels with colours cover this | partial |
| Custom fields | Text, number, choice, date | landed |
| Full-text search | Cmd-K over summaries, descriptions, comments and pages | landed |
| Query language | Filter query language (`assignee:me priority:high`) on lists and live page blocks | landed |
| Dashboards | Home: your work, sprint, due soon, activity, overview by status/type/priority/assignee | landed |
| Notifications | Inbox for mentions, comments and assignments; desktop reminders and opt-in daily digest | landed |
| Bulk edit | Status, assignee, priority, sprint, archive, delete; multi-card board select | landed |
| Import | Jira & Linear CSV, Trello JSON, GitHub issues JSON | landed |
| Export | Everything as JSON or Markdown zip, issues as CSV, pages as Markdown or PDF | landed |
| Project roles | owner, admin, member, guest; project admin, contributor, viewer | landed |
| Permission check on writes | Every change checks `can()` for the acting person | landed |
| Accounts and sign-in | One person on one machine | planned |
| Automation rules | Triggers on create/move to set priority, assign, label, move, sprint, or close children | landed |
| Workflow editor with transitions | Statuses and transition/field rules in Settings | landed |

## Handbook

| Workflow | Hermione | Status |
| --- | --- | --- |
| Space and page tree | Drag to reorder or nest | landed |
| Create and edit a page | Templates (built-in + custom); Markdown and Visual editors with toolbar, / blocks, @mentions | landed |
| Rich text | Markdown + block-in-place Visual tab, native SVG Mermaid flowcharts and sequence diagrams | landed |
| Version history | Every content change kept; compare any two; restore | landed |
| Page comments | Page-level and on selected text | landed |
| Templates | Meeting notes, decision record, retrospective, brief, how-to, plus custom saved templates | landed |
| Table of contents | For pages with three or more headings | landed |
| Icons and covers | | landed |
| Archive and delete | 30-day Trash with restore | landed |
| Links between issues and pages | Issue keys in pages become live chips; backlinks and `/issues` live blocks | landed |
| Page restrictions | Private pages visible only to their author | landed |
| Labels on pages | Label pages and filter the handbook by label | landed |
| Blogs | | planned |

## Assistant

| Capability | Hermione | Status |
| --- | --- | --- |
| Plain-English commands | ⌘J: built-in engine across 54 workspace tools, offline | landed |
| AI app MCP bridge | Local stdio → Unix socket MCP server for Claude Code, Antigravity, Cursor, Delta | landed |
| Your own model | Any OpenAI-compatible local server; training kit in `ml/` | landed |
| Hermione AI (Pro) | Downloads a v2 54-tool GGUF with progress and checksum, runs bundled llama-server (b12823) on demand | landed |
| Web answers (Pro) | SearXNG or Brave; searches and sources shown on every answer | landed |
| Drafting pages, multi-step plans | Draft specs/retros/release notes, page-to-issues, preview plans before >5 writes | landed |

## Plans

| Capability | Hermione | Status |
| --- | --- | --- |
| Free and Pro plans | Settings → Plan | landed |
| Licence keys | Ed25519-signed, checked offline, 14-day grace | landed |
| Automatic key delivery after payment | Store webhook | planned |
| Sync between devices | See `docs/next-steps.md` | planned |
| iPhone and iPad | See `docs/next-steps.md` | planned |

## Desktop

| Capability | Hermione | Status |
| --- | --- | --- |
| Runs offline as a Mac app | A 53 MB app (20 MB download) with no server inside, carrying only the model runtime; data in the app's folder or one you pick | landed |
| Native menus and shortcuts | File, Edit, View, Window, Help | landed |
| Quick capture | Shift-Cmd-Space from anywhere | landed |
| Reminders | macOS notifications for work due today or late | landed |
| Remembers window size and place | | landed |
| Signed and notarized | Needs an Apple Developer ID; see `docs/desktop-release.md` | partial |
| Updates | Checks GitHub releases; automatic install needs an update key | partial |
| Windows | Builds in CI on `windows-latest` | partial |

When a row changes, update this file in the same change.

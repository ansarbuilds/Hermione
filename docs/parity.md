# Capability parity

This is the inventory of workflows to rebuild. Status means:

- **landed** — usable in the sample, or covered by a domain test
- **schema** — the table exists, and there is no product behavior yet
- **planned** — not built

Jira and Confluence name the category. The Hermione column is our behavior.

## Work tracking

| Workflow | Hermione | Status |
| --- | --- | --- |
| Project with a key and a type | `HER`, software project | landed |
| Issue types: epic, story, task, bug, subtask | Domain, schema, issue list | landed |
| Summary, description, priority, points, labels, assignee, reporter | Sample issues | landed |
| Parent hierarchy | Epic, story, subtask in the sample | landed |
| Comments on an issue | Sample threads | landed |
| Watchers | Reporter and assignee seeded | schema |
| Attachments | | planned |
| Work logs and time tracking | | planned |
| Issue links: blocks, duplicates, relates | | planned |
| Votes | | planned |
| Statuses and categories | To do, In progress, In review, Done | landed |
| Named transitions | Five default transitions seeded | schema |
| Transition conditions, validators, post-functions | | planned |
| Screens per transition | | planned |
| Kanban columns | One column per status | landed |
| Drag a card, or move it with the status menu | Local to the browser tab | landed |
| Saved column move | | planned |
| WIP limits | `wip_limit` column, no enforcement | schema |
| Swimlanes | | planned |
| Quick filters | Type filter on the issue list | landed |
| Backlog of issues with no sprint | Backlog page | landed |
| Active sprint | Foundation, 17–28 Nov 2026 | landed |
| Start and complete a sprint | | planned |
| Story points | Field on the issue | landed |
| Velocity and burndown | | planned |
| Releases and fix versions | | planned |
| Components | | planned |
| Query language | | planned |
| Full-text search | | planned |
| Dashboards | | planned |
| Project roles | owner, admin, member, guest, plus project admin, contributor, viewer | landed |
| Permission check on writes | `can()` is tested and unused by the UI | landed |
| Issue security levels | | planned |
| Notifications | | planned |
| Automation rules | | planned |
| Bulk edit | | planned |
| Custom fields | | planned |
| Workflow editor | | planned |

## Handbook

| Workflow | Hermione | Status |
| --- | --- | --- |
| Space | Handbook, key `HAND` | landed |
| Page tree | Four sample pages | landed |
| Read a markdown page | Page view | landed |
| Create and edit a page | | planned |
| Version history | Version 1 is seeded | schema |
| Page comments | One comment on Workflow notes | landed |
| Inline comments | | planned |
| Templates | | planned |
| Page restrictions | | planned |
| Labels on pages | | planned |
| Rich text and macros | Markdown subset first | planned |
| Blogs | | planned |
| Search inside pages | | planned |
| Task lists inside a page | | planned |

When a row moves from planned to landed, update this file in the same change.

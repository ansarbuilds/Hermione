# Hermione

Hermione is a personal workspace for project tracking and notes: issues, kanban, a backlog, sprints, and a handbook of pages.

The workflows are the familiar ones teams already use. The code is original, written in this repository, and licensed under Apache-2.0. Jira and Confluence are Atlassian trademarks; Hermione is not affiliated with Atlassian. Those names show up here only to point at the category of product behavior we are rebuilding.

The GitHub repository is private while this foundation is in progress: https://github.com/ansarbuilds/Hermione

<p align="center">
  <img src="docs/screenshots/board-light.jpg" alt="The sprint board in light mode" width="49%">
  <img src="docs/screenshots/board-dark.jpg" alt="The sprint board in dark mode" width="49%">
</p>

## Install

- **Mac app:** download the `.dmg` from [Releases](https://github.com/ansarbuilds/Hermione/releases), drag Hermione into Applications, and right-click → **Open** the first time. Full steps: [docs/install.md](docs/install.md).
- **From source:** `pnpm install && pnpm dev`, then open http://localhost:5173.

New here? Read the [user guide](docs/user-guide.md).

## What you can use today

**Planning.** A sprint board you can drag, reorder and drive from the keyboard, with filters, swimlanes, WIP limits, quick add and a side panel for any card. A ranked backlog. Sprints you plan, start and complete, with a burndown, velocity and a report for each one. A roadmap of epics you can drag on a timeline. Releases.

**Issues.** Every field edits in place. Comments with @mentions, child issues as a checklist, links (blocks, relates, duplicates), attachments, a work log with estimates, full history, watchers, custom fields, archive and delete. Sort, filter, save views and bulk-edit in the list.

**Pages.** A handbook with templates, a Markdown editor with a toolbar and a `/` menu, tables and to-do lists, a table of contents, version history you can compare and restore, comments on selected text, icons and covers, and a tree you rearrange by dragging.

**Getting around.** A Home page with your work, an Inbox, ⌘K to search every issue, page and comment, and keyboard shortcuts for everything (press `?`). Light, dark or follow-the-system, seven colours plus your own, and a compact density.

**An assistant (⌘J).** Type what you want, like "create a bug for @priya due friday" or "plan the next sprint with 20 points", and Hermione does it, with Undo. It works offline and never touches the web; connect a model you trained to make it smarter ([docs/ai-assistant.md](docs/ai-assistant.md)).

**Hermione Pro (optional).** The app is free and open source. Pro (CA$10/month) adds Hermione's own AI model, which downloads once and runs on your Mac, web answers where only the search words leave your Mac, and sync (coming). Your data never depends on a plan. [docs/pro.md](docs/pro.md) · [what's next](docs/next-steps.md)

**Your data.** Several projects. Everything is saved in one file on your machine, with a daily backup, undo and redo (⌘Z), CSV import and export, and a full JSON export. Settings for the workflow, people, labels and fields.

<p align="center">
  <img src="docs/screenshots/home-light.jpg" alt="Home: your work, the sprint, and a project overview" width="49%">
  <img src="docs/screenshots/issue-dark.jpg" alt="An issue with its details, child issues and history" width="49%">
  <img src="docs/screenshots/sprints-light.jpg" alt="Sprint planning with a burndown chart" width="49%">
  <img src="docs/screenshots/page-dark.jpg" alt="A handbook page" width="49%">
</p>

Reset with **Settings → Your data → Reset the sample**. The desktop app keeps your data in its own folder, or one you choose; the browser version keeps it in that browser.

## Run it

```bash
pnpm install
pnpm dev
```

Open http://localhost:5173. This is the desktop app's interface in a browser
tab, with your data kept in that browser (IndexedDB) and changes to the code
showing as you save. It's for development and demos; use **Settings → Your
data → Export** to keep a copy, and **Restore from an export** to move it into
the desktop app.

The Next.js version (`apps/web`, which keeps its data in `apps/web/.hermione`)
still runs with `pnpm dev:web` on http://localhost:3000, while the move to the
single-page app finishes. To bring its data over, export **Everything (JSON)**
there and restore it in the new version.

## Desktop app

Hermione also runs as its own window on macOS and Windows, the same way a local app does: native menus, ⇧⌘Space quick capture from anywhere, reminders for work due today, and it remembers where you left the window. From this repository:

```bash
pnpm desktop
```

A packaged app (`.app` and `.dmg` on a Mac, an installer when the same command is run on Windows) is:

```bash
pnpm desktop:build
```

The desktop window keeps your changes in the app's own folder (`~/Library/Application Support/com.ansarbuilds.hermione` on a Mac).

## Map

| Path | Role |
| --- | --- |
| `apps/web` | Next.js interface |
| `packages/domain` | Types, permissions, sample workspace |
| `packages/core` | Every rule for changing a workspace, the library, saving |
| `crates/hermione-store` | The desktop app's store in Rust |
| `crates/hermione-sync` | The data as Automerge documents, for sync (not switched on yet) |
| `crates/hermione-relay` | The sync relay, and its Docker image ([docs/relay.md](docs/relay.md)) |
| `packages/db` | Schema left in the repo. The app does not use it. |
| `docs/parity.md` | Capability list and what is still open |
| `DESIGN.md` | Tokens, type, motion and components |
| `docs/install.md` | Installing, data, updating, troubleshooting |
| `docs/user-guide.md` | A tour of the app |
| `docs/how-it-works.md` | Visual story of how Hermione & its AI models were built, with screenshots, diagrams and costs |
| `docs/technical-deep-dive.md` | Full technical architecture, 21 tools, QLoRA pipeline, GPU benchmarks and bug postmortems |
| `docs/ai-assistant.md` | The assistant, training your own model, RunPod budget |
| `docs/training-on-a-mac.md` | Training the model on a MacBook Air with MLX |
| `ml/POD.md` | Training day on a RunPod pod, step by step |
| `docs/pro.md` | Hermione Pro: what's free and paid, licence keys, selling it |
| `docs/plan.md` | The full build checklist: 141 items in phases, with sizes |
| `docs/next-steps.md` | The plan in plain words: Rust core, sync, iPhone and iPad |
| `docs/research/` | Sourced research behind the plan (November 2026) |
| `ml/` | Dataset generator, fine-tuning, evaluation, GGUF export |
| `docs/roadmap.md` | Build order |
| `docs/build-cost.md` | Claude Code usage and total running cost to build the app and model |

## Checks

```bash
pnpm test        # domain rules and web helpers
pnpm typecheck
pnpm e2e         # browser tests and an accessibility scan of the desktop app's pages; uses your installed Chrome
pnpm e2e:web     # the same tests on the Next.js version (stop pnpm dev:web first)
pnpm smoke       # starts a built desktop app on a copy of old data (see docs/desktop-release.md)
pnpm screenshots # refreshes the images in docs/screenshots
```

See `DESIGN.md` for the visual system and `docs/desktop-release.md` for signing, updates and Windows builds.

## License

Apache-2.0. Copyright 2026 Mohamed Ansar.

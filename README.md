# Hermione

Hermione is a personal workspace for project tracking and notes: issues, kanban, a backlog, sprints, and a handbook of pages.

The workflows are the familiar ones teams already use. The code is original, written in this repository, and licensed under Apache-2.0. Jira and Confluence are Atlassian trademarks; Hermione is not affiliated with Atlassian. Those names show up here only to point at the category of product behavior we are rebuilding.

The GitHub repository is private while this foundation is in progress: https://github.com/ansarbuilds/Hermione

## What you can use today

- A sample workspace at `/w/hermione` with a board, backlog, issue list, issue pages, and a page tree.
- Create and edit issues and pages, and move cards on the board. Edited pages keep a version history. Everything you change is saved in a file on your machine. Delete that file to reset. In the browser that file is `apps/web/.hermione/workspace.json`. The desktop app uses its own folder instead.

## Run it

```bash
pnpm install
pnpm dev
```

Open http://localhost:3000.

## Desktop app

Hermione also runs as its own window on macOS and Windows, the same way a local app does. From this repository:

```bash
pnpm desktop
```

A packaged app (`.app` and `.dmg` on a Mac, an installer when the same command is run on Windows) is:

```bash
pnpm desktop:build
```

The desktop window keeps your changes in the app's own folder (`~/Library/Application Support/com.ansarbuilds.hermione` on a Mac). `pnpm dev` still uses `apps/web/.hermione`.

## Map

| Path | Role |
| --- | --- |
| `apps/web` | Next.js interface |
| `packages/domain` | Types, permissions, sample workspace |
| `packages/db` | Schema left in the repo. The app does not use it. |
| `docs/parity.md` | Capability list and what is still open |
| `docs/roadmap.md` | Build order |

## Checks

```bash
pnpm test
pnpm typecheck
```

## License

Apache-2.0. Copyright 2026 Mohamed Ansar.

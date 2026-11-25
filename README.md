# Hermione

Hermione is an independent workspace for project tracking and team knowledge: issues, kanban, a backlog, sprints, and a handbook of pages.

The workflows are the familiar ones teams already use. The code is original, written in this repository, and licensed under Apache-2.0. Jira and Confluence are Atlassian trademarks; Hermione is not affiliated with Atlassian. Those names show up here only to point at the category of product behavior we are rebuilding.

The GitHub repository is private while this foundation is in progress: https://github.com/ansarbuilds/Hermione

## What you can use today

- A sample workspace at `/w/hermione` with a board, backlog, issue list, issue pages, and a page tree.
- Create and edit issues and pages, and move cards on the board. Edited pages keep a version history. Changes to the sample workspace are saved to `apps/web/.hermione/workspace.json` on your machine; delete that file to reset. There is no sign-in yet, so changes are made as the workspace owner. (With Postgres connected, changes are not saved yet.)
- Domain rules for issue keys, the default workflow, and `can()` permissions, with tests.
- A Postgres schema and a seed that loads the same sample workspace.

## Run it

```bash
pnpm install
pnpm dev
```

Open http://localhost:3000.

## Store the sample in Postgres

```bash
docker compose up -d
pnpm db:push
pnpm db:seed
cp apps/web/.env.example apps/web/.env.local
```

Restart `pnpm dev`. The sidebar switches from “Sample data” to “Postgres”. `pnpm db:seed` wipes the Hermione tables and reloads the sample.

The local database password in `docker-compose.yml` is a development default.

## Map

| Path | Role |
| --- | --- |
| `apps/web` | Next.js interface |
| `packages/domain` | Types, permissions, sample workspace |
| `packages/db` | Drizzle schema, loader, seed |
| `docs/parity.md` | Capability list and what is still open |
| `docs/roadmap.md` | Build order |

## Checks

```bash
pnpm test
pnpm typecheck
```

## License

Apache-2.0. Copyright 2026 Mohamed Ansar.

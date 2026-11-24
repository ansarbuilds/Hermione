# Architecture

```mermaid
flowchart LR
  web["apps/web"]
  domain["packages/domain"]
  db["packages/db"]
  pg[(Postgres)]
  web --> domain
  web --> db
  db --> domain
  db --> pg
```

`packages/domain` has no database and no React. It owns issue keys, the permission policy, workflow defaults, board and backlog selection, page trees, a small markdown parser, and the sample workspace.

`packages/db` mirrors that workspace in Postgres with Drizzle. `loadWorkspace` maps rows back into the domain `Workspace` type. The seed writes the fixture. The web app calls the loader only when `DATABASE_URL` is set, and falls back to the fixture if Postgres is unreachable or empty.

`apps/web` is a Next.js App Router interface. Server components read the workspace. The board is a client component: a move changes React state in the tab and does not write.

## Request path

1. `/w/hermione/board` resolves the slug.
2. `getWorkspace` tries Postgres, then the fixture.
3. `boardColumns` keeps issues whose sprint is the active one.
4. The client board can move a card between status columns locally.

## Persistence path

`docker compose` starts Postgres 17. `pnpm db:push` applies the Drizzle schema. `pnpm db:seed` truncates the Hermione tables and inserts the sample. The web process reads `apps/web/.env.local`.

## What the schema already holds

Organizations, members, projects, workflows, statuses, transitions, sprints, issues, labels, comments, watchers, boards, columns, spaces, pages, page versions, page comments, and an activity event. Several of those tables have no editor yet. The parity list says which is which.

# 001 — Stack

Hermione is a TypeScript monorepo.

- pnpm workspaces
- `packages/domain` for rules, with node:test
- `packages/db` for Drizzle and Postgres 17
- `apps/web` for Next.js and React
- CSS in one stylesheet, so the visual language is ours while the surface is still small

Postgres is the system of record. The first search can be Postgres full text. Auth is intentionally absent until the records can be saved. The sample workspace has to run with `pnpm dev` and no database, so a missing `DATABASE_URL` uses the fixture.

We will revisit a component library when the screens stop fitting in one stylesheet.

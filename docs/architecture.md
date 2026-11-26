# Architecture

```mermaid
flowchart LR
  web["apps/web"]
  core["packages/core"]
  domain["packages/domain"]
  db["packages/db"]
  pg[(Postgres)]
  web --> core
  core --> domain
  web --> domain
  web --> db
  db --> domain
  db --> pg
```

`packages/domain` has no database and no React. It owns issue keys, the permission policy, workflow defaults, board and backlog selection, page trees, a small markdown parser, and the sample workspace.

`packages/core` holds every rule for changing a workspace. A change is a plain object (`{ type: "issue.move", issueId, statusId }`). `applyDraft(workspace, change, ctx)` checks permission, validates, edits the workspace and returns a change record (who, when, what, which ids) plus a result; `apply` also adds the values before and after, field by field (`diffValues`). The web app's server actions are thin wrappers that call `commit(slug, change)` in `apps/web/lib/commit.ts`. Data is saved through a `Store` (`packages/core/src/store.ts`) in format v3: lists keyed by id, issues ordered by fractional string ranks. `apps/app` is the single-page app that replaces it: the same library and shared views (`apps/web/views/`), in a browser on IndexedDB or in the desktop app on the Rust store (`pnpm desktop`); the desktop app has no server inside. There every change shows at once: `createLive` (`packages/core/src/live.ts`) shows the saved workspace with changes still saving applied on top, and rolls a change back if its save fails. The assistant (`packages/core/src/assistant`) gets its reads, saves and network passed in: `fetch` on Node, Rust commands in the desktop app (`net_commands.rs`). Licence keys are read in the core (`licence.ts`) with the signature check passed in; in the desktop app Rust checks it and also runs Hermione AI (`models.rs`: the signed model list, downloads, `llama-server`). The jobs the Node server did for the desktop window (saving to Downloads, reminders, the update check, moving the data folder, the diagnostics log) are Rust commands too (`desktop_commands.rs`). See `docs/decisions/003-core.md`. Sync (Phase E, `docs/decisions/004-sync.md`) keeps the data as Automerge documents in `crates/hermione-sync`: `Replica::commit` writes a saved v3 file into them, `merge` brings in another device's copy and `projection` gives the v3 file back; when a workspace is read, `repair` (`packages/core/src/repair.ts`) settles what a merge left inconsistent, such as two issues with one number. Between devices, changes travel as sealed, signed envelopes (`envelope.rs`, `exchange.rs`). The relay that carries them between devices is `crates/hermione-relay` (`docs/relay.md`). Pairing and the recovery phrase are `keys.rs` and `pairing.rs`; the desktop app keeps the keys in the Keychain (`keychain.rs`). The app doesn't use the documents yet.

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

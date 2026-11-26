# 003 — One core for every platform

Status: accepted, November 2026. Replaces the "Postgres is the system of record"
part of [001](001-stack.md): Hermione keeps your data on your devices.

## The problem

Every change (move a card, edit a field, plan a sprint) is written inside a
Next.js server action. The rules, the permission check and the activity entry
are repeated in about 60 places across 8 files, and they all need Node. An
iPhone can't run Node, sync needs every change as data it can send, and undo
should not copy the whole project.

## Decision

1. **The logic is TypeScript, in `packages/core`.** Each change is a plain
   object (`{ type: "issue.move", issueId, statusId }`). One function,
   `apply(workspace, change, ctx)`, checks permission, applies the rule and
   returns the new workspace plus a **change record**: who, what, when, and
   which records it touched. The same code runs in Node today and in the app
   window on Mac, iPad, iPhone, Windows and Android later.
2. **Storage, sync, encryption and the model run in Rust** (Tauri). They don't
   decide rules; they save, back up and move changes between devices.
3. **Next.js gives way to a single-page app** (Vite and TanStack Router) once
   the core and a Rust store exist. Components and CSS carry over; only where
   the data comes from changes.

## How we get there without breaking the app

The server actions stay, but become thin: read the workspace, call
`apply`, save. Screens don't change. Then a `Store` interface (memory,
browser-dev, Tauri) replaces the file code in `local-store.ts`, then the Rust
store, then the single-page app, then the bundled Node goes.

## Trade-offs

- **Why not all Rust?** It would mean writing every rule twice: once in Rust,
  once for the screens that preview changes before saving (optimistic updates).
- **Why not keep Node?** iPhones and iPads can't run it, and it adds about
  40 MB to the Mac app.
- **Why plain objects for changes?** They can be logged, sent over sync,
  replayed in tests and shown in history. Functions can't.
- **Cost:** a big refactor with no visible feature. We keep it safe with the
  existing e2e tests and an upgrade test for every old data file.

## Data format v3 (done)

Records keyed by id instead of arrays (`packages/core/src/records.ts`), and
fractional ranks (`packages/domain/src/rank.ts`: strings that sort between any
two neighbours) so two devices can reorder without clashing. Moving a card now
changes only that card's rank. The app still works with arrays in memory; the
conversion happens where data is saved and loaded. v1 and v2 files upgrade on
first read, and the old file is kept in `backups/workspace-v2-<date>.json` the
first time v3 is saved.

## Store interface (done)

`packages/core/src/store.ts` defines a `Store`: named text documents plus
binary attachments. Adapters: `FileStore` (Node, `apps/web/lib/file-store.ts`,
writes a temp file, fsyncs, then renames), `MemoryStore` (tests),
`BrowserStore` (IndexedDB) and `TauriStore` (forwards to Rust commands). `apps/web/lib/local-store.ts` only talks to a `Store`.

## Rust storage (done)

`crates/hermione-store` implements the same `Store` contract in Rust with
only the standard library: temporary file, `sync_all`, rename, then a sync of
the folder; a daily copy of `workspace` in `backups/` (14 kept); and a lock on
`.lock` so only one process writes. Undo stays a document written by the
TypeScript core, so undo behaves the same everywhere.

`apps/desktop/src-tauri/src/store_commands.rs` exposes it as Tauri commands.
tauri-specta generates `packages/core/src/stores/tauri-bindings.ts`
(`cargo test export_bindings`); CI fails if the file is out of date. The store
opens on the first command, so it never competes with the bundled Node server,
which still owns the folder until the single-page app (B8) replaces it.
Attachments cross the bridge as number arrays for now; raw binary responses
are a later speed-up.

## The Vite app (in progress)

`apps/app` is the single-page app (Vite, TanStack Router). It reuses apps/web
without copies:

- The data layer moved into the core: `createLibrary(store)` in
  `packages/core/src/library.ts` does what `local-store.ts` did (reads,
  upgrades, commits, undo, backups, settings) on any `Store`.
  `apps/web/lib/local-store.ts` is now that library on a `FileStore`; the Vite
  app uses it on the Rust store in Tauri, or IndexedDB in a browser.
- Page bodies move into shared views (`apps/web/views/`), rendered by a thin
  Next.js page or a TanStack route.
- In the Vite build, `next/link`, `next/navigation` and `next/cache` become
  small stand-ins (`apps/app/src/shims`), and `lib/local-store`, `lib/commit`
  and `lib/workspace` become browser versions with the same exports. Server
  actions that only call `commit()` run unchanged in the browser. Actions
  that need Node (the model server, file dialogs, diagnostics) are stubs until
  they move to Rust (B10).

Pages read the workspace from a small cache in `apps/app/src/data.ts` that
`commit()` reloads before it returns, so a redirect after a change (to a
new issue, say) always sees the change.

Ported so far: the shell (sidebar, palette, shortcuts, undo), the board, the
backlog, the issue list, viewing, creating and editing an issue, sprints and
sprint reports, the roadmap, releases and the inbox. Each page's code loads
when it is first opened.
Other routes show a short "not here yet" note.

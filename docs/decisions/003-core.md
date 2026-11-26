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

## Data format v3 (next step)

Records keyed by id instead of arrays, and fractional ranks (strings that sort
between any two neighbours) so two devices can reorder without clashing. v2
files upgrade automatically, and the old file is kept as a backup.

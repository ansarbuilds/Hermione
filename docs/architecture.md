# Architecture

For the user-facing architectural overview, see [`docs/guide/architecture.md`](guide/architecture.md). For the full engineering and ML reference, see [`docs/technical-deep-dive.md`](technical-deep-dive.md).

```mermaid
flowchart LR
  desktop["apps/desktop (Tauri 2 / Rust)"]
  app["apps/app (Vite SPA)"]
  ui["apps/web/components"]
  core["packages/core"]
  domain["packages/domain"]
  store["crates/hermione-store"]
  sync["crates/hermione-sync"]
  mcp["apps/mcp/hermione-mcp.mjs"]

  desktop --> app
  app --> ui
  app --> core
  ui --> domain
  core --> domain
  desktop --> store
  desktop -.-> sync
  mcp -->|"bridge.sock (0600)"| desktop
```

- **`packages/domain`** owns pure workspace types, issue keys, permissions, workflow defaults, board/backlog selection, page trees, the native SVG Mermaid parser/layout, and sample fixtures.
- **`packages/core`** holds every rule for changing a workspace (`applyDraft` / `apply` with before/after diffs for Undo/Redo), optimistic live state (`createLive`), reports, import/export, offline Ed25519 licence parsing, and the 56-tool assistant (`54` workspace tools + `2` web tools).
- **`apps/app`** is the shipped single-page React/Vite interface; it runs against **`crates/hermione-store`** inside the Tauri desktop app (`pnpm desktop`) and against IndexedDB in a browser tab (`pnpm dev`).
- **`apps/desktop`** is the Rust Tauri 2 shell: native menus, Spotlight indexing, reminders, global quick capture, local MCP Unix-socket bridge (`bridge.rs`), Ed25519/SHA-256 verification, and on-demand `llama-server` management (`models.rs`).
- **`crates/hermione-sync` & `crates/hermione-relay`** implement Automerge CRDT replication, sealed/signed envelopes, Wi-Fi sync, and the self-hostable sync relay (`docs/relay.md`), ready for the upcoming sync rollout.
- **`apps/web` & `packages/db`** remain available for legacy Next.js/Postgres development (`pnpm dev:web`), while shared UI components in `apps/web/components` power `apps/app`.

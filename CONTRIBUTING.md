# Contributing

Hermione is a local-first workspace built around a single TypeScript core and a Rust desktop shell:

- **`packages/domain`** — Workspace types, permissions, and sample fixtures.
- **`packages/core`** — Every rule for changing a workspace, the 56-tool assistant, reports, import, and export.
- **`apps/app` & `apps/web/components`** — The Vite interface shipped in the desktop app and the shared React components/themes (`DESIGN.md`).
- **`crates/hermione-store` & `apps/desktop`** — Rust local storage, Tauri 2 shell, menus, Spotlight, MCP socket bridge, and model runtime.

Put workspace rules and assistant behavior in `packages/core` before wiring interface changes, and add a test whenever a rule could regress.

```bash
pnpm install
pnpm test
pnpm typecheck
node scripts/licences.mjs
```

The sample people, emails, and workspace are fixtures. Do not commit secrets, personal data, or `.env.local`.

Please do not contribute copied product source, trademarks, or visual assets from other tools. Hermione's implementation stays original under Apache-2.0. See [`docs/decisions/002-independent-implementation.md`](docs/decisions/002-independent-implementation.md).

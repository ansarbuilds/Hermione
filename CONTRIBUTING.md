# Contributing

Pick a row in [`docs/parity.md`](docs/parity.md). Put the rule in `packages/domain` or the shape in `packages/db` before the interface depends on it. Add a test when the behavior is a rule someone could get wrong.

```bash
pnpm install
pnpm test
pnpm typecheck
```

The sample people, emails, and workspace are fixtures. Do not commit secrets, customer data, or `.env.local`.

The repository is private. Please do not publish copied product source, trademarks, or visual assets from other tools. Hermione’s implementation stays original. See [`docs/decisions/002-independent-implementation.md`](docs/decisions/002-independent-implementation.md).

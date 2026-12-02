# Security

Hermione is a local-first app with no cloud accounts: your workspace stays in a folder on your Mac, the MCP bridge listens only on a user-private Unix socket (`0600`), model lists and Pro licences are verified offline with Ed25519 signatures, and optional web lookups block local and private network addresses. See [`docs/security-review.md`](docs/security-review.md) and [`docs/guide/privacy-and-security.md`](docs/guide/privacy-and-security.md) for details.

## Reporting a vulnerability

Please **do not** open a public GitHub issue for a security vulnerability. Report it privately through [GitHub Private Vulnerability Reporting](https://github.com/ansarbuilds/Hermione/security/advisories/new) with steps to reproduce and affected versions.

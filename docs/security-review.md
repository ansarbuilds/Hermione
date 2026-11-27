# Security review (Q4), November 2026

What was checked in the desktop app and the code it shares with the web
version, what was changed, and what is still open. Repeat it before each
major release; the tests named below fail if the locked-down parts loosen.

## Window and content security policy

- **CSP** (`apps/desktop/src-tauri/tauri.conf.json`): `default-src 'self'`, no
  `unsafe-eval`, `object-src 'none'`, `base-uri 'self'`, and `connect-src`
  limited to the app and the IPC bridge, so the page has no network of its
  own. Guarded by `security_tests::the_shipped_csp_stays_strict`.
- `script-src 'unsafe-inline'` remains, for the boot script that sets the theme
  and language before first paint. **Open:** move it to a hashed script
  (`'sha256-…'`) so inline scripts can be dropped entirely.
- **Navigation** (`allow_navigation` in `lib.rs`): web links open in the
  default browser. **Changed:** every scheme that wasn't http, https or mailto
  used to load inside the window. Now only the app's own (`tauri:`, `about:`,
  `blob:`) do, so `file:`, `data:` and other apps' schemes can't. Guarded by
  `only_the_apps_own_pages_load_in_the_window`.
- **Capabilities:** windows get `core:default` only; there is no shell, fs or
  http plugin. Guarded by `windows_get_only_core_permissions`.

## Tauri commands

Every command is listed in `store_commands.rs::commands()` and typed by
tauri-specta; there is no catch-all.

- **Store names** go through `check_name` in `hermione-store`: no `..`, no
  absolute paths, no separators but `/`. Tested with traversal cases.
- **Attachments** accept ids made of `[a-zA-Z0-9-]` only.
- **Downloads** (`save_download`) take a plain file name (`plain_name`), only
  write to ~/Downloads, and never overwrite: a busy name gets a number.
- **Data folder move** canonicalises both paths before comparing them.
- **Logs** are capped and trimmed in place.

## Web fetches (the assistant's "+ Web")

- `net_page` reads https only, refuses `localhost`, `.local` and private,
  loopback, link-local, CGNAT, multicast and IPv6-local addresses, and re-checks
  every redirect (at most five). Pages are cut at 2 MB and must be text.
- **Changed:** the address check and the connection used to look the name up
  separately, so a name could answer "public" to the check and "local" to the
  connection (DNS rebinding). The connection is now pinned to the addresses
  that passed the check (`resolve_to_addrs`); TLS still checks the name.
  Tested live by `reads_a_public_page` (ignored by default: it needs the network).
- Search goes only to the person's own SearXNG or to Brave; the workspace
  itself is never sent.

## Content

- Markdown is parsed into React elements, never set as HTML. Links pass
  `safeHref` (http, https and mailto only); outside links get
  `rel="noreferrer"`.
- The only raw HTML in the app is the boot script in `layout.tsx`, a constant.
- Private pages (C35) are filtered by `forViewer` before any view gets data,
  and `guardPrivate` refuses changes to someone else's private page.

## Secrets and keys

- Sync secrets live in the login keychain. Tests use the separate service
  `com.ansarbuilds.hermione.sync.test`.
- Licences and model lists are verified with Ed25519 public keys built into
  the app. The private keys are not in the repository, and nothing in the
  build reads them.

## Supply chain

- `scripts/licences.mjs` checks every npm package's and crate's licence (CI,
  and monthly by schedule); Dependabot opens monthly update pull requests
  (`.github/dependabot.yml`).

## Still open

1. Hash the boot script and drop `'unsafe-inline'` from `script-src`.
2. A VoiceOver walk-through and a look at the signed, notarised build: both
   need the real app on a Mac (owner).
3. A third-party review before selling to teams.

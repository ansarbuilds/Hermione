# Releasing the desktop app

`pnpm desktop:build` makes `Hermione.app` and a `.dmg` in
`apps/desktop/src-tauri/target/release/bundle/`. It runs on the Mac that built
it. Three things need your accounts before it can go to other people.

## 1. Sign and notarize (macOS)

Other Macs refuse to open an app that Apple hasn't notarized. You need a paid
Apple Developer account and a **Developer ID Application** certificate in your
login keychain.

```bash
export APPLE_SIGNING_IDENTITY="Developer ID Application: Your Name (TEAMID)"
export APPLE_ID="you@example.com"
export APPLE_PASSWORD="app-specific-password"   # appleid.apple.com → App-Specific Passwords
export APPLE_TEAM_ID="TEAMID"
pnpm desktop:build
```

The build script signs the bundled `llama-server` and its libraries. Tauri
signs the app with `src-tauri/Entitlements.plist`, submits it for notarization
and staples the ticket when these variables are set.

## 2. Updates

Hermione updates itself: **Hermione → Check for Updates…** downloads the new
version, checks its signature, installs it and offers **Restart now**. Your work
is saved before it restarts.

### One-time setup

1. Make the update signing key (keep it with your licence key):
   ```bash
   pnpm --filter @hermione/desktop exec tauri signer generate -w ~/.hermione-license/updater.key
   ```
   It asks for a password and prints the **public key**.
2. In GitHub → the repository → **Settings → Secrets and variables → Actions**:

   | Kind | Name | Value |
   | --- | --- | --- |
   | Variable | `HERMIONE_UPDATER_PUBKEY` | The public key it printed |
   | Secret | `TAURI_SIGNING_PRIVATE_KEY` | The contents of `~/.hermione-license/updater.key` |
   | Secret | `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | The password you chose |

   For Mac signing (section 1) in CI, also add these secrets:
   `APPLE_CERTIFICATE` (your Developer ID `.p12`, as base64:
   `base64 -i cert.p12 | pbcopy`), `APPLE_CERTIFICATE_PASSWORD`,
   `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID`.
   Each one is optional. Without it, that step is skipped.

**If the updater key is lost**, nobody can be sent an automatic update until
they download a build that has the new public key. **If it leaks**, make a new
one at once. Back it up.

### Shipping a version

1. Bump `version` in `apps/desktop/src-tauri/tauri.conf.json` and add the
   release to `apps/web/lib/changelog.ts` (it's shown once after the update).
   Run the smoke test: it starts a release build on a copy of an old (v2) data
   folder, waits for the page to read it through the Rust store, and checks the
   log stays clean. Your own data isn't touched.
   ```bash
   HERMIONE_SKIP_LLAMA=1 pnpm --filter @hermione/desktop exec tauri build --no-bundle
   pnpm smoke
   ```
2. Tag and push: `git tag v0.4.1 && git push origin v0.4.1`.
3. CI builds the Mac and Windows apps, signs them, writes `latest.json` and
   makes a **draft** release. Check it, then press **Publish**. Apps see the
   update only once the release is published.
4. Check the published release has `models.json` (CI copies it from the
   previous release, and stops if there is none). The app reads the model list
   from the latest release; without it, Settings → Assistant offers only the
   untrained preview. 0.3.0 first shipped without it. If a release lacks it:
   `gh release download v0.2.0 -p models.json && gh release upload vX.Y.Z models.json`.

Builds made without `HERMIONE_UPDATER_PUBKEY` (like your own `pnpm desktop:build`)
fall back to comparing versions with the latest GitHub release and linking to it.

## 3. Windows

Build on Windows (or in CI on `windows-latest`): `pnpm install` then
`pnpm desktop:build` makes an `.msi` and an `.exe` installer. Hermione AI's
bundled runtime is Mac-only for now; on Windows it uses a model server you run.
CI already builds these and uploads them as `hermione-windows-latest`; the
release job does not attach them yet. What it takes to sign and publish
Windows, and to ship Android, is [the plan](windows-android.md).

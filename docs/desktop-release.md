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

The build script signs the bundled Node with the hardened runtime and
`src-tauri/Entitlements.plist` (V8 needs JIT). Tauri signs the app, submits it
for notarization and staples the ticket when these variables are set.

## 2. Updates

**Hermione → Check for Updates…** compares the running version with the latest
GitHub release of `ansarbuilds/Hermione` and links to it. It needs the
repository (or at least its releases) to be public. To publish one:

```bash
gh release create v0.2.0 apps/desktop/src-tauri/target/release/bundle/dmg/*.dmg --generate-notes
```

Fully automatic in-place updates (`tauri-plugin-updater`) also need an update
signing key. Generate it with `pnpm tauri signer generate`, keep the private
key out of the repository, and add the public key to `tauri.conf.json`.

## 3. Windows

Build on Windows (or in CI on `windows-latest`): `pnpm install` then
`pnpm desktop:build` makes an `.msi` and an `.exe` installer. The build bundles
the Node that runs the build, so use the official Node installer there.

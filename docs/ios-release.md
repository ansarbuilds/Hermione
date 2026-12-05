# iPad & iPhone Release Guide (App Store & TestFlight)

This guide covers building, signing, testing, and submitting Hermione for iPadOS and iOS (Phase F1–F12).

## Targets & Bundle Identifiers

Generated deterministically by `pnpm --filter @hermione/desktop run ios:init` (`scripts/configure-ios.mjs`):

| Target | Bundle Identifier | Purpose |
| --- | --- | --- |
| `hermione-desktop_iOS` | `com.ansarbuilds.hermione` | Main iPad & iPhone app, Siri/Shortcuts `AppIntents`, StoreKit 2, Apple `FoundationModels`, Automerge E2EE sync |
| `HermioneShareExtension` | `com.ansarbuilds.hermione.ShareExtension` | System Share Sheet → Hermione Triage inbox (F5) |
| `HermioneWidgets` | `com.ansarbuilds.hermione.Widgets` | Home Screen / Lock Screen widgets: *Due Today* & *Sprint Progress* (F6) |

All three targets share the App Group **`group.com.ansarbuilds.hermione`** so shared links/notes and widget snapshots stay 100% local on the device.

## One-Command Local Build

```bash
# 1. Generate Xcode project + wire Share Extension, Widgets, AppIntents, StoreKit & PrivacyInfo
pnpm --filter @hermione/desktop run ios:init

# 2. Build for Apple Silicon iPad / iPhone Simulator
pnpm --filter @hermione/desktop exec tauri ios build --debug --target aarch64-sim --ci

# 3. Archive for TestFlight / App Store Connect
pnpm --filter @hermione/desktop exec tauri ios build --export-method app-store-connect
```

For local StoreKit 2 subscription testing in Xcode:
1. Open `apps/desktop/src-tauri/gen/apple/hermione-desktop.xcodeproj`.
2. Edit Scheme (`hermione-desktop_iOS`) → **Run → Options → StoreKit Configuration** → select `Hermione.storekit`.

## App Store Connect Setup (F10–F12)

1. **Identifiers & App Group (Apple Developer Portal):**
   - Register App Group `group.com.ansarbuilds.hermione`.
   - Enable **App Groups** (`group.com.ansarbuilds.hermione`) on all three App IDs (`com.ansarbuilds.hermione`, `.ShareExtension`, `.Widgets`).
2. **In-App Purchase Subscriptions (Guideline 3.1.1 & 3.1.3(b)):**
   - Create Subscription Group **Hermione Pro** with:
     - `com.ansarbuilds.hermione.pro.monthly`
     - `com.ansarbuilds.hermione.pro.yearly`
   - On non-US storefronts (including Canada), Hermione hides external web checkout links and licence-key entry, using StoreKit 2 exclusively while still honouring existing multiplatform Pro vaults synced under Guideline 3.1.3(b).
3. **App Privacy Labels (`PrivacyInfo.xcprivacy`):**
   - **Data Not Collected:** Hermione collects zero analytics, zero telemetry, and zero personal data. Sync envelopes are end-to-end encrypted (`XChaCha20-Poly1305`) on-device before reaching any relay.
   - Required-reason APIs declared in `apps/desktop/ios/PrivacyInfo.xcprivacy`: `C617.1` (file timestamps inside app container), `CA92.1` (app-scoped `UserDefaults`), and `E174.1` (checking free disk space before downloading on-device AI weights).
4. **App Review Notes (copy into App Store Connect):**
   - **No sign-in required:** Hermione works completely offline out of the box. Tap *Continue* on the welcome screen to create a local workspace immediately.
   - **On-device AI models (Guideline 2.5.2):** Hermione uses Apple's on-device `FoundationModels` framework where available. Optional open-weight model files (`GGUF` data weights, never executable code) use **"Download model"** wording.
   - **Local Network prompt:** Triggered by Hermione's optional peer-to-peer Wi-Fi sync (`NSLocalNetworkUsageDescription`) so nearby devices belonging to the same user vault can sync directly on LAN without internet.

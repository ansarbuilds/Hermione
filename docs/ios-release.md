# iPad & iPhone Release Guide (App Store & TestFlight)

Hermione for iPad and iPhone ships **100% free with every feature unlocked** (offline projects, end-to-end encrypted sync, Wi-Fi nearby sync, Share Sheet, Home Screen widgets, Siri Shortcuts, and on-device Apple Intelligence). No accounts, subscriptions, or in-app purchases are needed.

## Targets & Bundle Identifiers

Generated deterministically by `pnpm --filter @hermione/desktop run ios:init` (`scripts/configure-ios.mjs`):

| Target | Bundle Identifier | Purpose |
| --- | --- | --- |
| `hermione-desktop_iOS` | `com.ansarbuilds.hermione` | Main iPad & iPhone app, Siri/Shortcuts `AppIntents`, Apple `FoundationModels`, Automerge E2EE sync |
| `HermioneShareExtension` | `com.ansarbuilds.hermione.ShareExtension` | System Share Sheet → Hermione Triage inbox (F5) |
| `HermioneWidgets` | `com.ansarbuilds.hermione.Widgets` | Home Screen / Lock Screen widgets: *Due Today* & *Sprint Progress* (F6) |

All three targets share the App Group **`group.com.ansarbuilds.hermione`** so shared links/notes and widget snapshots stay 100% local on your device.

## One-Command Local Build

```bash
# 1. Generate Xcode project + wire Share Extension, Widgets, AppIntents & PrivacyInfo
pnpm --filter @hermione/desktop run ios:init

# 2. Build for Apple Silicon iPad / iPhone Simulator
pnpm --filter @hermione/desktop exec tauri ios build --debug --target aarch64-sim --ci

# 3. Archive & upload to TestFlight / App Store Connect
pnpm --filter @hermione/desktop exec tauri ios build --export-method app-store-connect
```

## Step-by-Step Setup (Your Apple Account)

### Step 1 — Apple Developer Portal (5 minutes, one time)
Go to [developer.apple.com/account/resources/identifiers/list](https://developer.apple.com/account/resources/identifiers/list):

1. **Create the App Group:**
   - Click **`+`** → **App Groups** → Continue.
   - Identifier: **`group.com.ansarbuilds.hermione`** → Register.
2. **Register the 3 App IDs (and attach the App Group to each):**
   - `com.ansarbuilds.hermione` *(App)* → check **App Groups** → Configure → select `group.com.ansarbuilds.hermione`.
   - `com.ansarbuilds.hermione.ShareExtension` *(App)* → check **App Groups** → Configure → select `group.com.ansarbuilds.hermione`.
   - `com.ansarbuilds.hermione.Widgets` *(App)* → check **App Groups** → Configure → select `group.com.ansarbuilds.hermione`.

### Step 2 — Run on Your Own Physical iPad & iPhone
1. Run `open apps/desktop/src-tauri/gen/apple/hermione-desktop.xcodeproj`.
2. Click **`hermione-desktop`** in Xcode's left sidebar → under **Targets**, click each of the 3 targets (`hermione-desktop_iOS`, `HermioneShareExtension`, `HermioneWidgets`) → **Signing & Capabilities**:
   - Check **Automatically manage signing**.
   - Set **Team** to your Apple Developer team (`472MDQQZJS`).
3. Plug in your iPad or iPhone (or connect wirelessly), pick it in Xcode's top device dropdown, and press **`⌘R`**.

### Step 3 — Pair & Sync Your Mac, iPad, and iPhone
You have two ways to sync:
- **Zero-server Wi-Fi Nearby Sync (works immediately on your home Wi-Fi):**
  - If you run `hermione-relay` locally (or on a small `$5/mo` VPS / Fly.io / Railway container using the root `Dockerfile` / `docker-compose.yml`) to complete the initial QR pairing, any devices paired to the same vault automatically discover each other over local Wi-Fi (`NSLocalNetworkUsageDescription`) and sync directly peer-to-peer even with no internet!
  - To start a local relay on your Mac for pairing on the same LAN:
    ```bash
    HERMIONE_RELAY_ADDR=0.0.0.0:8787 cargo run --release --manifest-path crates/hermione-relay/Cargo.toml
    ```
  - Or deploy `crates/hermione-relay` behind HTTPS (e.g. `sync.ansarbuilds.dev`) so your Mac, iPad, and iPhone also sync when you're away from home on cellular/5G.

### Step 4 — TestFlight & App Store Connect (Free App — No IAP Needed)
1. Go to [appstoreconnect.apple.com](https://appstoreconnect.apple.com) → **Apps** → **`+`** → **New App**:
   - Platform: **iOS** (covers both iPhone and iPad automatically).
   - Name: **Hermione** (or *Hermione — Offline Tracker*).
   - Bundle ID: **`com.ansarbuilds.hermione`**.
   - Pricing: **$0.00 (Free)** — no Paid Apps agreement or subscriptions required!
2. **App Privacy:**
   - Select **No, we do not collect data from this app** (matches `PrivacyInfo.xcprivacy`).
3. **App Review Notes (paste into App Review Information):**
   - *"Hermione is a 100% free, open-source, offline-first project tracker and wiki. No account or login is required — tap Continue on the welcome screen to create a local workspace immediately. On-device AI uses Apple's built-in FoundationModels framework locally. Local Network permission is used only for optional peer-to-peer Wi-Fi sync between the user's own paired devices."*
4. Upload the build from Terminal (or Xcode **Product → Archive → Distribute App → App Store Connect**):
   ```bash
   pnpm --filter @hermione/desktop exec tauri ios build --export-method app-store-connect
   ```

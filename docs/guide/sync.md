---
title: Sync across Mac, iPad & iPhone
description: How end-to-end encrypted Automerge sync connects your Mac, iPad and iPhone over Wi-Fi and through a zero-knowledge relay — including a $0/month self-hosted setup.
---

# Sync across Mac, iPad & iPhone

Hermione keeps your workspace on each device first, then synchronises changes
automatically across your **Mac**, **iPad**, and **iPhone** using
**Automerge CRDTs** and **end-to-end encryption**.

Two devices can both edit the same project while offline — on a plane, on
cellular, or with the relay unreachable — and merge cleanly without overwriting
each other when they reconnect.

## How sync connects your devices

Devices use two paths:

1. **Direct on the same Wi-Fi (LAN):** devices on the same local network sync
   directly with each other with no internet needed.
2. **Anywhere via a blind relay (`hermione-relay`):** when a device is away
   from home (cellular or another network), it pushes and pulls **sealed
   envelopes** through a lightweight Rust + SQLite relay. The relay never has
   the encryption keys and cannot read your projects, issues, or pages.

```mermaid
flowchart LR
  subgraph Devices["Your devices (Keys stay in OS Keychain)"]
    MAC["Mac App<br/>Tauri 2 + Rust<br/>hermione-store + hermione-sync"]
    IPAD["iPad App<br/>Tauri 2 iOS + Swift Extensions<br/>Widgets · Share Sheet · App Intents"]
    IPHONE["iPhone App<br/>Tauri 2 iOS + Swift Extensions<br/>Widgets · Share Sheet · Quick Capture"]
  end

  MAC <-->|"Direct Wi-Fi LAN sync<br/>(works with no internet)"| IPAD
  MAC <-->|"Direct Wi-Fi LAN sync"| IPHONE

  subgraph Relay["Blind Sync Relay ($0/mo self-hosted or VPS)"]
    CF["Cloudflare Named Tunnel<br/>HTTPS + WebSocket<br/>(e.g. sync.yourdomain.dev)"]
    HR["hermione-relay (Rust)<br/>127.0.0.1:8787 · launchd / Docker"]
    DB[("relay.sqlite3<br/>Sealed envelopes & blobs only")]
    CF <--> HR <--> DB
  end

  MAC <-->|"Sealed Automerge deltas<br/>HTTPS + WSS"| CF
  IPAD <-->|"Sealed Automerge deltas<br/>HTTPS + WSS"| CF
  IPHONE <-->|"Sealed Automerge deltas<br/>HTTPS + WSS"| CF
```

## Pairing & end-to-end encryption flow

Vault keys are generated on your first device and stored in the operating
system's Keychain (`login.keychain-db` on macOS, Keychain Services on
iOS/iPadOS) — never inside your data folder.

```mermaid
sequenceDiagram
  participant Mac as Mac (Existing device)
  participant Relay as Blind Relay (hermione-relay)
  participant Phone as iPad / iPhone (New device)

  Note over Mac: 1. Create vault & store Ed25519 + X25519 + Vault keys in Keychain
  Mac->>Relay: POST /v1/vaults (signed with Mac device key)
  Mac->>Relay: POST /v1/vaults/{vault}/pairing (6-minute mailbox)
  Mac-->>Phone: One-time pairing code (shown on screen)

  Note over Phone: 2. Generate device keys in iOS Keychain
  Phone->>Relay: PUT /v1/pairing/{mailbox}/hello (sealed with pairing code)
  Mac->>Relay: GET /v1/pairing/{mailbox}/hello
  Mac->>Relay: POST /v1/vaults/{vault}/devices (authorize Phone)
  Mac->>Relay: PUT /v1/pairing/{mailbox}/welcome (vault keys sealed to Phone X25519)
  Phone->>Relay: GET /v1/pairing/{mailbox}/welcome

  Note over Mac,Phone: 3. Ongoing E2EE CRDT sync
  Phone->>Phone: Edit issue → Automerge delta → encrypt & sign envelope
  Phone->>Relay: POST /v1/vaults/{vault}/docs/{doc} (ciphertext only)
  Relay-->>Mac: WebSocket push {"cursor": n}
  Mac->>Relay: GET /v1/vaults/{vault}/docs/{doc}?after=prev
  Mac->>Mac: Verify signature → decrypt → Automerge merge → atomic save
```

## What the relay can and cannot see

| Data | Visible to the relay? | Why |
| --- | --- | --- |
| Project names, issues, descriptions, comments | **No** | Sealed on-device with the vault key before upload |
| Wiki pages & attachments | **No** | Split into encrypted chunks (up to 4 MiB) before upload |
| Vault encryption keys | **No** | Stored only in macOS / iOS Keychain; transferred sealed via X25519 |
| Vault ID, device public keys, envelope size & timestamp | Yes (metadata only) | Required to authenticate devices, enforce sequence numbers, and push WebSocket cursors |

Even if someone copies `relay.sqlite3` off the server, they only get
authenticated ciphertext envelopes. If you lose the relay completely, your
devices still hold the full workspace and can upload to a fresh relay at any
time.

## Hosting options & cost comparison

`hermione-relay` is a single statically-linked Rust binary backed by one SQLite
file (~5–15 MB RAM). You can host it for **$0/month** on your Mac or run it on
any small cloud host:

| Option | Monthly cost | Uptime | Best for |
| --- | --- | --- | --- |
| **Mac + `launchd` + Cloudflare Named Tunnel** | **$0 / mo** | Whenever your Mac is awake | Solo builders with a Mac + domain on Cloudflare |
| **Docker + Caddy on a small VPS** | ~$4–6 / mo | 24/7 | Always-on sync even when your Mac is asleep |
| **Railway / Fly.io / Render** | ~$5 / mo | 24/7 | Zero-maintenance container hosting with persistent volume |

## Run your own $0/month permanent relay on macOS

If you own a domain on Cloudflare, you can run `hermione-relay` as a permanent
macOS background service behind a **Cloudflare Named Tunnel** with a fixed
hostname (never changes on reboot, unlike temporary `trycloudflare.com` quick
tunnels):

1. **Build the release relay binary:**

   ```bash
   cargo build --release --manifest-path crates/hermione-relay/Cargo.toml
   ```

2. **Create a Cloudflare Named Tunnel and route a subdomain:**

   ```bash
   brew install cloudflared
   cloudflared tunnel login
   cloudflared tunnel create hermione-relay
   cloudflared tunnel route dns hermione-relay sync.yourdomain.dev
   ```

3. **Write `~/.cloudflared/hermione-relay.yml`:**

   ```yaml
   tunnel: <your-tunnel-uuid>
   credentials-file: /Users/<you>/.cloudflared/<your-tunnel-uuid>.json
   ingress:
     - hostname: sync.yourdomain.dev
       service: http://127.0.0.1:8787
     - service: http_status:404
   ```

4. **Keep both running automatically with `launchd`:**
   Create two LaunchAgents in `~/Library/LaunchAgents/` (`RunAtLoad: true`,
   `KeepAlive: true`) — one running `hermione-relay` bound to `127.0.0.1:8787`
   with `HERMIONE_RELAY_DB` pointed at
   `~/Library/Application Support/com.ansarbuilds.hermione/relay.sqlite3`, and
   one running `cloudflared tunnel --config ~/.cloudflared/hermione-relay.yml run`.

5. **Verify & connect in Hermione:**

   ```bash
   curl -sS https://sync.yourdomain.dev/health
   # ok
   ```

   Then open **Settings → Sync** on your Mac, enter `https://sync.yourdomain.dev`,
   click **Turn on sync** → **+ Add a device**, and enter the pairing code on
   your iPad and iPhone.

For Docker, Caddy, environment variables, and the full HTTP/WebSocket relay API,
see [`docs/relay.md`](https://github.com/ansarbuilds/Hermione/blob/main/docs/relay.md).

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| Status shows **Offline** after a restart | Using a temporary `trycloudflare.com` URL that expired | Turn sync off on each device, switch to a permanent Named Tunnel or VPS URL, and re-pair |
| *"Couldn't remove from the keychain: An invalid record was encountered"* on macOS | Stale ACL record in `login.keychain-db` after an app re-sign | Clear the stale entry with `security delete-generic-password -s "com.ansarbuilds.hermione.sync"`, then click **Turn sync off on this device...** again |
| New device doesn't see updates immediately | Relay WebSocket reconnecting after sleep | Tap **Sync now** in **Settings → Sync** to trigger an immediate pull/push |

<p align="center">
  <img src="film/public/icon.png" alt="" width="96" height="96">
</p>

<h1 align="center">Hermione</h1>

<p align="center">
  <b>Your work, on your Mac, iPad &amp; iPhone.</b><br>
  A local-first project tracker and wiki in one app, synced end-to-end encrypted across your Apple devices,<br>
  with an offline assistant, custom 2B AI models, and MCP support.
</p>

<p align="center">
  <a href="https://github.com/ansarbuilds/Hermione/releases/latest"><b>Download for Mac</b></a> ·
  <a href="https://ansarbuilds.dev/p/hermione/">Website</a> ·
  <a href="https://ansarbuilds.dev/p/hermione/docs/">Docs</a> ·
  <a href="https://huggingface.co/ansarbuilds/hermione-models">Model on Hugging Face</a>
</p>

<p align="center">
  <a href="https://ansarbuilds.dev/p/hermione/#film"><img src="docs/screenshots/film-poster.jpg" alt="Watch the 58-second film: Hermione's board with the assistant open" width="88%"></a><br>
  <sub>▶ Watch the 58-second film</sub>
</p>

## What it is

Hermione brings boards, sprints, a roadmap and a wiki together in one Mac app.
Everything lives in a folder on your Mac: no account, no server, no tracking.
Press **⌘J** and say what you want ("move HER-2 to done and give HER-5 to
Priya"); Hermione makes the change, tells you what it did, and offers Undo.

The workflows are the familiar ones teams already use. The code is original,
written in this repository, and Apache-2.0. Jira and Confluence are Atlassian
trademarks; Hermione is not affiliated with Atlassian.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/full/board-dark.webp">
  <img src="docs/screenshots/full/board-light.webp" alt="The sprint board">
</picture>

## Install

1. Download `Hermione_0.4.3_aarch64.dmg` from
   [Releases](https://github.com/ansarbuilds/Hermione/releases/latest) (about 20 MB).
2. Drag Hermione into Applications.
3. The first time, right-click it → **Open** → **Open**.

Needs macOS 11 or later on Apple silicon. Full steps and fixes:
[Install](docs/guide/install.md).

## Features

| | |
| --- | --- |
| **Planning** | A board with workflow rules and WIP limits, a ranked backlog, triage with single keys, sprints with burndown and velocity, a roadmap of epics, releases. [Guide](docs/guide/planning.md) |
| **Issues** | Every field edits in place; subtasks, links, a work log with a timer, attachments, comments with @mentions, full history, custom fields. Filters like `assignee:me priority:high`. [Guide](docs/guide/issues.md) |
| **Pages** | A wiki with a Markdown and a Visual editor, mermaid diagrams, live issue lists, templates, backlinks, version history, private pages. [Guide](docs/guide/pages.md) |
| **Reports and goals** | Cycle and lead time, cumulative flow, created vs resolved, sprint reports, quarterly goals with linked epics, every project on one page. [Guide](docs/guide/reports-and-goals.md) |
| **Getting around** | ⌘K for everything, quick capture from any app (⇧⌘Space), macOS Spotlight, Inbox, My day, undo history (⇧⌘H). [Guide](docs/guide/getting-around.md) |
| **Your data** | One folder, 14 daily backups, a 30-day Trash, import from Jira, Linear, Trello or GitHub, export to Markdown, CSV, JSON or PDF. [Guide](docs/guide/your-data.md) |

<table>
  <tr>
    <td><picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/full/issue-dark.webp"><img src="docs/screenshots/full/issue-light.webp" alt="An issue with its Details panel"></picture></td>
    <td><picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/full/diagrams-dark.webp"><img src="docs/screenshots/full/diagrams-light.webp" alt="A page with a mermaid diagram"></picture></td>
  </tr>
  <tr>
    <td><picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/full/sprints-dark.webp"><img src="docs/screenshots/full/sprints-light.webp" alt="Sprints with a burndown"></picture></td>
    <td><picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/full/reports-dark.webp"><img src="docs/screenshots/full/reports-light.webp" alt="Reports"></picture></td>
  </tr>
</table>

## Make it yours

Six themes (Stone, Paper, Graphite, Harbour, Clay and Terminal), each with a
light and a dark side. Pick any accent colour, the type, and how round the
corners are, or put your own picture behind it all: the sidebar, menus and
board turn to frosted glass over it. Save the result as your own theme and
share it as a file. Every combination is checked to keep text readable, and
High contrast takes it to 7:1. Motion follows macOS Reduce motion, or you can
turn it fully on or off. [Appearance](docs/guide/settings.md#appearance)

<table>
  <tr>
    <td><picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/full/picture-dark.webp"><img src="docs/screenshots/full/picture-light.webp" alt="The board over the person's own picture, with glass columns"></picture></td>
    <td><picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/full/settings-appearance-dark.webp"><img src="docs/screenshots/full/settings-appearance-light.webp" alt="Appearance settings with the theme gallery"></picture></td>
  </tr>
</table>

## What you can do across devices

| Capability | Mac | iPad | iPhone | AI apps via MCP |
| --- | --- | --- | --- | --- |
| **Planning** (board, backlog, sprints, roadmap, releases) | Full (keyboard + drag) | Full (touch + swipe + Move sheet) | Full (compact mobile nav + swipe) | Read & update via 54 tools |
| **Wiki & docs** (Markdown, Visual editor, Mermaid, backlinks) | Full | Full | Full | Create, read, update, search |
| **Reports & goals** (burndown, cycle time, cumulative flow) | Full | Full | Full | Summarize & catch-up |
| **E2EE Automerge sync** (LAN Wi-Fi + blind relay) | Live | Live | Live | Live via Mac workspace |
| **On-device AI (`⌘J`)** | Instant parser + Hermione AI 2B + BYO | Instant offline parser | Instant offline parser | Host app's own LLM |
| **Native OS integration** | Spotlight, Quick Capture (`⇧⌘Space`), menus | Share Sheet, Widgets, Siri/Shortcuts | Share Sheet, Widgets, Siri/Shortcuts | Local socket (no API key) |
| **Price** | Free (Apache-2.0) | **100% Free ($0)** | **100% Free ($0)** | Free |

## How sync connects Mac, iPad & iPhone

Devices sync offline-first with **Automerge CRDTs** and **end-to-end encryption**
(vault keys stay in macOS / iOS Keychain and never touch the relay). On the same
Wi-Fi, devices sync directly; away from home, they exchange sealed envelopes
through `hermione-relay` (Rust + SQLite), which you can self-host for **$0/month**
on your Mac via `launchd` + a Cloudflare Named Tunnel.

```mermaid
flowchart LR
  subgraph Devices["Your devices (Keys stay in OS Keychain)"]
    MAC["Mac App<br/>Tauri 2 · hermione-store + hermione-sync"]
    IPAD["iPad App<br/>Tauri 2 iOS · Widgets · Share Sheet"]
    IPHONE["iPhone App<br/>Tauri 2 iOS · Quick Capture · Shortcuts"]
  end

  MAC <-->|"Direct Wi-Fi LAN sync"| IPAD
  MAC <-->|"Direct Wi-Fi LAN sync"| IPHONE

  subgraph Relay["Zero-Knowledge Sync Relay ($0/mo self-hosted or VPS)"]
    CF["Cloudflare Named Tunnel<br/>HTTPS + WebSocket"]
    HR["hermione-relay (Rust)<br/>127.0.0.1:8787"]
    DB[("relay.sqlite3<br/>Encrypted envelopes only")]
    CF <--> HR <--> DB
  end

  MAC <-->|"Sealed Automerge deltas"| CF
  IPAD <-->|"Sealed Automerge deltas"| CF
  IPHONE <-->|"Sealed Automerge deltas"| CF
```

| Hosting option | Monthly cost | Uptime | Notes |
| --- | --- | --- | --- |
| **Mac + `launchd` + Cloudflare Named Tunnel** | **$0 / mo** | While your Mac is awake | Permanent hostname (`sync.yourdomain.dev`), zero cloud bill |
| **Docker + Caddy on a small VPS** | ~$4–6 / mo | 24/7 | Always-on even when Mac is asleep |
| **Railway / Fly.io** | ~$5 / mo | 24/7 | Managed container with persistent SQLite volume |

Full pairing sequence, threat model & setup guide: [Sync across Mac, iPad & iPhone](docs/guide/sync.md) · [Relay API](docs/relay.md).

## The assistant & AI models

Press **⌘J**. A built-in engine answers common requests offline in
milliseconds. Anything it can't place goes to a model: **Hermione AI** on your
Mac, or your own llama.cpp, Ollama or LM Studio server. It works through 56
tools (54 for the workspace, 2 for the web), can look things up in the project
before it answers, takes follow-ups like "same for HER-6" or "oops, I meant in
progress", shows a plan before more than five changes, always asks before
deleting, archiving, clearing the project or closing a sprint, and every answer
is one Undo. Both published Hermione AI models are trained on all 54 workspace
tools (plus web search and page reading on the + Web model).
[How it works](docs/guide/assistant.md)

**Use it from your AI apps too.** Claude Code, Delta, Antigravity, Cursor and other
MCP apps can find, create and change issues, sprints and pages, or ask Hermione,
with their own model and no API key; changes show at once and Undo takes them back.
[Set it up](docs/guide/ai-apps.md)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/full/assistant-plan-dark.webp">
  <img src="docs/screenshots/full/assistant-plan-light.webp" alt="The assistant showing a plan of six changes">
</picture>

## Hermione AI & model routing

Press **⌘J** and Hermione routes your request through a fast, safe pipeline:

```mermaid
flowchart LR
  U["⌘J prompt (or MCP client)"] --> P{"Built-in engine<br/>(<5 ms, offline)"}
  P -->|Matched| EX["Tool Executor<br/>Plan >5 · Max 25 · 1-click Undo"]
  P -->|Complex / multi-step| M{"Local LLM backend"}
  M -->|54 tools| M1["Hermione AI 2B v2<br/>1.32 GB · 95.8% exact"]
  M -->|56 tools + Web| M2["Hermione AI 2B + Web v2<br/>1.32 GB · 96.7% exact"]
  M -->|Free BYO| M3["Ollama / LM Studio / llama.cpp"]
  M1 & M2 & M3 --> EX --> R["packages/core (rules)"] --> S["hermione-store + sync"]
```

A 2B model trained for one job: turning what you type into Hermione's tool
calls. Qwen3.5-2B, fine-tuned with Unsloth QLoRA (`r=32`) on 30,000 generated
conversations, quantised to `Q4_K_M` (1.32 GB), and run by a bundled
`llama-server` on `127.0.0.1`. The model list is Ed25519-signed and every file
is SHA-256 checked.

![Hermione AI v2 model benchmarks against the 85% release gate](docs/guide/img/model-benchmarks-v2.svg)

| Model | Tools | Exact match (240 unseen) | Right tool | Size | Status |
| --- | --- | --- | --- | --- | --- |
| **Hermione AI 2B + Web v2** | 56 (54 workspace + 2 web) | **96.7%** | 99.2% | 1.32 GB | **Shipped** |
| **Hermione AI 2B v2** | 54 workspace | **95.8%** | **100%** | 1.32 GB | **Shipped** |
| Qwen3-4B (QLoRA) | 54 workspace | 74.8% | — | ~2.5 GB | Held back (<85% gate) |
| Qwen3.5-2B + Web (base) | 56 | 52.1% | — | 1.32 GB | Baseline |
| Qwen3.5-2B (base) | 54 | 42.5% | — | 1.32 GB | Baseline |

Weights, model card and checksums: [Hugging Face](https://huggingface.co/ansarbuilds/hermione-models) ·
[Models](docs/guide/models.md) · [Train your own](docs/guide/train-your-own.md)

## Free and Pro

Every feature in the app is free, forever, and the code is Apache-2.0.
**Hermione Pro** (CA$10 a month or CA$100 a year) adds the trained model in one
click, web answers, and sync (coming). If Pro ends, your data stays and keeps
working. [Pro](docs/guide/pro.md)

## Docs

The full guide, with screenshots of every view, is at
**[ansarbuilds.dev/p/hermione/docs](https://ansarbuilds.dev/p/hermione/docs/)**,
and in this repository under [`docs/guide`](docs/guide):

[Introduction](docs/guide/introduction.md) ·
[Install](docs/guide/install.md) ·
[Planning](docs/guide/planning.md) ·
[Issues](docs/guide/issues.md) ·
[Pages](docs/guide/pages.md) ·
[Getting around](docs/guide/getting-around.md) ·
[Keyboard](docs/guide/keyboard.md) ·
[Reports and goals](docs/guide/reports-and-goals.md) ·
[Settings](docs/guide/settings.md) ·
[Your data](docs/guide/your-data.md) ·
[The assistant](docs/guide/assistant.md) ·
[AI apps](docs/guide/ai-apps.md) ·
[Models](docs/guide/models.md) ·
[Train your own](docs/guide/train-your-own.md) ·
[Architecture](docs/guide/architecture.md) ·
[Sync](docs/guide/sync.md) ·
[Privacy and security](docs/guide/privacy-and-security.md) ·
[Pro](docs/guide/pro.md) ·
[FAQ](docs/guide/faq.md) ·
[Changelog](docs/guide/changelog.md)

Deeper reading: [how it was built](docs/how-it-works.md),
[technical deep dive](docs/technical-deep-dive.md),
[what it cost](docs/build-cost.md), and the
[launch audit](docs/audit/2026-11-28-launch-audit.md).

## Build from source

```bash
pnpm install
pnpm dev            # the app's interface in a browser tab, http://localhost:5173
pnpm desktop        # the Mac app in its own window
pnpm desktop:build  # a packaged .app and .dmg
```

In a browser tab your data lives in IndexedDB; the Mac app keeps it in
`~/Library/Application Support/com.ansarbuilds.hermione`. The older Next.js
version (`apps/web`) still runs with `pnpm dev:web` on http://localhost:3000.

| Path | Role |
| --- | --- |
| `apps/app` | The interface (React, Vite) the Mac app shows |
| `apps/web` | Components and actions `apps/app` reuses; the older Next.js version |
| `apps/desktop` | The Tauri 2 shell in Rust (Mac, iPad & iPhone): menus, Spotlight, model runtime, MCP, sync |
| `apps/desktop/ios` | Native Swift extensions for iPad & iPhone: Share Sheet, Widgets, App Intents, App Group |
| `packages/domain` | Types, permissions, the sample workspace |
| `packages/core` | Every rule for changing a workspace, the assistant, reports, import, export |
| `crates/hermione-store` | The data folder in Rust: atomic writes, backups, a lock |
| `crates/hermione-sync` | Live Automerge CRDT + E2EE sync engine across Mac, iPad & iPhone |
| `crates/hermione-relay` | Zero-knowledge sync relay (`launchd` + Cloudflare Tunnel $0/mo or Docker, [docs/relay.md](docs/relay.md)) |
| `ml/` | Dataset generator, QLoRA training, evaluation, GGUF export |
| `film/` | The launch film, made with Remotion from real screen recordings |
| `docs/guide/` | The user guide; `docs/site/` builds it into the docs website |
| `DESIGN.md` | The theme engine, tokens, type, motion and the anti-slop rules |

## Checks

```bash
pnpm test        # TypeScript tests
pnpm typecheck
pnpm e2e         # browser tests and an accessibility scan, using your installed Chrome
cargo test --manifest-path crates/hermione-store/Cargo.toml
pnpm smoke       # starts a built desktop app on a copy of old data
```

See [`docs/desktop-release.md`](docs/desktop-release.md) for signing, updates
and Windows builds, and [`SECURITY.md`](SECURITY.md) to report a security issue.

## License

Apache-2.0. Copyright 2026 Mohamed Ansar. The Hermione name and logo are
trademarks; forks should use their own.

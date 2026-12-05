# The build plan

Everything left to make Hermione a product people pay for, in the order to
build it: 133 items in 8 phases, plus 8 ongoing quality items. Each item says what
it is, why it matters, and a rough size:

- **S**: a day or less
- **M**: a few days
- **L**: one to three weeks

The *why* behind the big choices is in [next-steps.md](next-steps.md) (plain
words) and [research/2026-11-roadmap-research.md](research/2026-11-roadmap-research.md)
(sources). This file is the checklist. Tick items as they land and keep
[parity.md](parity.md) in step.

**For now:** payments and licences are parked. Running from source (`pnpm dev`)
unlocks every Pro feature automatically, and the owner has a lifetime key for
the installed app (`~/.hermione-license/owner-key.txt`, pasted into
**Settings → Plan**). The store, checkout and automatic key emails come back in
Phase H.

## Decisions already made

These shape everything below. Change them deliberately, not by drift.

1. **The app's logic stays in TypeScript; storage, sync and the AI model run in
   Rust.** Every screen and rule (moving a card, planning a sprint) runs inside
   the app window as TypeScript, the same code on Mac, iPad, iPhone, Windows and
   Android. Rust (inside Tauri) does what needs the machine: saving files
   safely, backups, sync, encryption, running the model. *Why not all Rust?*
   It would mean writing the app twice. *Why not keep Node?* iPhones can't run
   it.
2. **Next.js gives way to a plain single-page app (Vite + TanStack Router).**
   Next.js needs a server for pages like `/w/hermione/issues/HER-5`; a phone has
   no server. The React components and CSS move over unchanged. Only the page
   "wiring" (where data comes from) changes.
3. **Sync uses Automerge with an encrypted relay** that can't read your data,
   plus direct Wi-Fi sync between nearby devices. Loro is the backup
   choice.
4. **One Pro plan** at CA$10/month or CA$100/year. It can be split into AI and
   AI + Web tiers later.
5. **Models are Apache-2.0 bases:** Qwen3.5 2B for Hermione AI, Qwen3 4B for a
   stronger option. You train them on RunPod; the app downloads and runs them.
6. **iPad before iPhone, Mac first throughout.** Windows and Android follow the
   same code.

## Timeline at a glance

| Phase | What | Version | Rough time |
| --- | --- | --- | --- |
| A | Ready to sell on the Mac | 0.3 | 2–3 weeks |
| B | The new core (no Node, instant UI) | 0.4 | 4–6 weeks |
| C | Everyday power features | 0.5 | 6–8 weeks, in slices |
| D | Hermione AI 1.0 (your trained model) | 0.5–0.6 | runs alongside C |
| E | Sync between devices | 0.7 | 6–8 weeks |
| F | iPad and iPhone | 1.0 | 8–10 weeks |
| G | Windows and Android | 1.x | 4–6 weeks |
| H | Launch and business | alongside F | ongoing |

Phases A and D can overlap with others. B must finish before E and F start,
because sync and mobile are built on the new core. Building C before B would
mean writing those features twice, so only small C items that don't touch data
storage go before B.

## Phase A — Ready to sell on the Mac (v0.3)

Make the current Mac app something a stranger can install, trust and use
without Terminal.

| # | Item | Why | Size |
| --- | --- | --- | --- |
| A1 | ✅ Owner and developer Pro unlock | Build and use Pro features without payments | S |
| A2 | ✅ Bundle `llama-server` inside the app | Hermione AI must work without `brew install` | M |
| A3 | ✅ Model manifest (name, size, SHA-256, minimum app version) fetched from releases | Ship new models without a new app build | S |
| A4 | ✅ Resumable model downloads with pause, cancel and a free-disk check | 1–2 GB downloads fail on hotel Wi-Fi | M |
| A5 | ✅ Show the model's memory use; refuse models too big for the Mac | An 8 GB Air shouldn't freeze | S |
| A6 | 🟡 Apple Developer ID signing and notarization in CI (wired up; needs your certificate as a secret) | Removes the "can't be opened" warning (needs your account) | M |
| A7 | ✅ Automatic updates (Tauri updater, signed; turns on once the key is added, see desktop-release.md) | People never update by hand | M |
| A8 | ✅ "What's new" sheet after an update | Users see what they're paying for | S |
| A9 | ✅ Settings split into pages with a left list | Settings is now too long to scroll | M |
| A10 | ✅ Every empty screen gets a one-click example | Blank screens lose new users | M |
| A11 | ✅ Three-tip tour after the welcome wizard (⌘K, ⌘J, drag) | Most people never find the assistant | S |
| A12 | ✅ About window: version, credits, open-source licences (Node, llama.cpp, Qwen) | Licences require the notices | S |
| A13 | ✅ Privacy screen: exactly what leaves the Mac and when | The selling point, made visible | S |
| A14 | ✅ Local log file and "Copy diagnostics" in Help | Support without telemetry | S |
| A15 | ✅ Richer sample projects (software team, personal, marketing launch) | Show more than one use case | M |
| A16 | ✅ Performance pass with a 5,000-issue workspace; virtualised long lists | Big projects must stay smooth | M |

## Phase B — The new core (v0.4)

Rebuild the plumbing so everything after it is faster to build and runs
everywhere. Users notice speed: every click applies instantly.

| # | Item | Why | Size |
| --- | --- | --- | --- |
| B1 ✅ | Architecture decision record (`docs/decisions/003-core.md`) | Write down decisions 1–2 above with trade-offs | S |
| B2 ✅ | `packages/core`: every change (move card, edit field, plan sprint…) as a pure TypeScript function with tests | One set of rules for every platform | L |
| B3 ✅ | Typed change records (who, what, when, before/after). `apply` fills in `values`: each issue and page's changed fields as they were and became (whole when created or deleted), and any other part of the workspace that changed. `diffValues(before, after)` gives the same for any two workspaces. Nothing stores records yet: sync (E) and the undo panel (C25) will | One source for history, undo, notifications and sync | M |
| B4 ✅ | Data format v3: records keyed by id, fractional ranks for order; automatic upgrade from v2 | Required for sync without conflicts | M |
| B5 ✅ | `Store` interface with memory, browser-dev and Tauri adapters (Tauri adapter uses B6's commands; the desktop app has run on it since B8) | The app stops caring where data lives | M |
| B6 ✅ | Rust storage crate (`crates/hermione-store`): atomic writes, fsync, daily backups, attachments, single-writer lock; undo history is a document the shared core writes | Safe saving without Node | L |
| B7 ✅ | Typed Rust ↔ TypeScript bindings for commands (tauri-specta; `cargo test export_bindings`, checked in CI) | No string-typed calls | S |
| B8 ✅ | Move pages to a Vite single-page app with TanStack Router; keep every component and style (`apps/app`: every page, first-run welcome and new project; fonts bundled.) | Static app that runs on phones | L |
| B9 ✅ | Optimistic updates everywhere, with rollback and an error toast (`packages/core/src/live.ts`: every change in `apps/app` shows at once and saves behind it; a failed save undoes only that change and says so. A change keeps its time and ids when saved. The Next.js version still waits for the server) | The "Linear feel" | M |
| B10 ✅ | Assistant, licences and Hermione AI models on the core and Rust (`packages/core/src/assistant`; licence keys read in `packages/core/src/licence.ts`, signatures checked by Rust, Node or WebCrypto; `net_commands.rs` for model and web calls, reading only public https pages; `models.rs` for the signed model list, resumable checked downloads and `llama-server`). Plan and Assistant settings work in `apps/app`; a browser tab says models need the desktop app | No server needed | M |
| B11 ✅ | Quick capture, reminders, export, CSV import and attachments on the new core (`apps/app` has /capture, builds exports in the page, reads attachments from the store; the desktop app saves files to Downloads, shows reminders, checks for updates and moves the data folder in Rust, `src-tauri/src/desktop_commands.rs`; the menu reaches the new app through the same `window.hermione` bridge). | Keep every feature working | M |
| B12 ✅ | Remove the bundled Node: the desktop app is `apps/app` on the Rust store (Diagnostics moved to Rust too). Without llama.cpp the app is 16.4 MB, down from 137 MB (102 MB of Node, 23 MB of server). It asks for your data 0.4 s after launch; the old app's server alone took 0.56 s to answer, before its page loaded | Smaller, faster app | S |
| B13 ✅ | Upgrade test: every old `workspace.json` and backup opens unchanged. Seven data folders, each written by an old version's own code (board moves only, v1, v2 as first shipped, with undo, v0.2.0, last v2, and v3), are read by the core, the file store and the Rust store; reading changes no byte, the first save keeps the old file in `backups/`, backups restore, exports import and old undo steps still work. It found one loss: a folder from the very first version, with only `board-moves.json`, opened as the plain sample. Fixed | Nobody loses data | S |
| B14 ✅ | Port e2e tests (browser-dev adapter plus a Tauri smoke test). The 23 browser tests run on the desktop app's pages (Vite, IndexedDB, a fresh seeded browser per test) and on the Next.js version from one file, and now fail on any page error or console error. That found a `redirect()` at the end of an action escaping as an uncaught error, and a missing icon. `pnpm smoke` starts a release build on an old data folder and checks the page reaches the Rust store | Keep the safety net | M |
| B15 ✅ | Browser version keeps working for development (`pnpm dev`): it now starts the single-page app on http://localhost:5173 (IndexedDB, live reload; the Next.js version is `pnpm dev:web`). The data settings say where a browser keeps the data and ask the browser to keep it, and **Restore from an export** (new, in every version) brings an "Everything (JSON)" file in, keeping the data before it as a backup. Restoring or importing also clears undo history, whose steps belonged to the old data. CI's browser tests, which had never run since B8 (Playwright can't install on Ubuntu 26.04), are pinned to 24.04 | Fast iteration, demos | S |

## Phase C — Everyday power features (v0.5)

What people compare against Linear, Jira and Things. Shipped in slices of 4–6
items.

### Capture and triage

| # | Item | Why | Size |
| --- | --- | --- | --- |
| C1 ✅ | Triage inbox: items captured from ⌘K land here (project setting), off the board and backlog; accept (A), take (M), snooze (S) or decline (D) with one key | Keeps the backlog clean | M |
| C2 ✅ | Natural-language quick add on the board and in ⌘K (type anything, or start with +): "Fix login tomorrow p1 @sam #web 3pts" | Fastest way to capture | M |
| C3 ✅ | Menu bar mini window: today's work and quick add (click the menu bar icon; issues open in the main window) | Hermione without switching apps | M |
| C4 ✅ | Paste screenshots and drop files into descriptions and comments: saved as attachments, shown inline | Bugs are mostly screenshots | S |
| C5 ✅ | Duplicate warning while typing a new issue ("Similar: HER-12") | Fewer duplicates | S |
| C6 ✅ | Recurring issues (Settings → Recurring): made on their day when the project opens, once per day even across devices | Common request | M |
| C7 ✅ | Issue templates (bug, feature, chore) with default fields | Consistent reports | S |

### Views and finding things

| # | Item | Why | Size |
| --- | --- | --- | --- |
| C8 ✅ | Filter language: `status:open assignee:me due<7d label:web` (and @name, #label, p1, is:late, -negation, "phrases") in the issue list and backlog, with clickable building blocks | Power users, and the assistant can write it | L |
| C9 ✅ | Saved views on board and backlog, not just the list (each page keeps its own) | Everyone has their own board | M |
| C10 ✅ | Group by assignee, status, epic, label, priority or sprint in the list and backlog, with counts; saved with views | Scan work faster | M |
| C11 ✅ | Calendar view by due date | Deadlines at a glance | M |
| C12 ✅ | Dependencies on the roadmap: blocked-by arrows, warnings | Plan realistically | L |
| C13 ✅ | Workload view: points per person per sprint | Spot overload | M |
| C14 ✅ | "My day": pick today's issues, a focused list | The Things-style daily habit | M |
| C15 ✅ | Spotlight indexing: find issues from macOS search. Every live issue and page goes into CoreSpotlight (`src-tauri/src/spotlight.rs`, through the objc2 crates Tauri already builds), refreshed when the data changes; choosing a result opens it in Hermione. "Show issues and pages in Spotlight" in Settings → Privacy turns it off and empties the index. Choosing a result needs the signed app to check by hand | Native feel | M |
| C16 ✅ | Recent items and search filters in ⌘K | Faster jumping | S |
| C17 ✅ | Every action and setting searchable in ⌘K | Keyboard-first | S |

### Working on issues

| # | Item | Why | Size |
| --- | --- | --- | --- |
| C18 ✅ | Rich-text editor (WYSIWYG, Markdown underneath) for pages and descriptions: a Visual tab in every editor shows the text formatted, block by block; click a block (or its Edit button) to change just its Markdown, with the toolbar, / menu, @mentions and files working there. No editor library: the Markdown is always the source, so nothing is converted back from HTML. Remembers Write or Visual | Non-technical users | L |
| C19 ✅ | Right-click menus on cards, rows and pages | Expected on the Mac | M |
| C20 ✅ | Board multi-select (shift/⌘-click) with bulk move and edit | Fewer repeated drags | M |
| C21 ✅ | Reorder sub-issues; turn a checklist line into an issue | Breaking work down | S |
| C22 ✅ | Start/stop timer for time tracking | Freelancers bill by it | S |
| C23 ✅ | Reactions and votes on issues and comments | Light feedback | S |
| C24 ✅ | Trash: deleted issues and pages kept 30 days | Mistakes are recoverable | M |
| C25 ✅ | Undo history panel: the last 30 changes, jump back to any | Confidence to experiment | M |

### Workflow and automation

| # | Item | Why | Size |
| --- | --- | --- | --- |
| C26 ✅ | Allowed transitions and required fields per status | Teams with process | M |
| C27 ✅ | Automation rules: "when moved to Done, close sub-issues", "when created with label bug, set priority High" | Removes chores | L |
| C28 ✅ | Goals: link epics to quarterly goals with progress | Why the work matters | M |
| C29 ✅ | Portfolio home across all projects | People run several projects | M |
| C30 ✅ | Project icons, colours, archive and restore | Tidy sidebar | S |

### Pages

| # | Item | Why | Size |
| --- | --- | --- | --- |
| C31 ✅ | Live issue lists inside pages (`/issues status:open label:web`) | Plans that stay current | M |
| C32 ✅ | Backlinks: "linked from" on pages and issues | A real knowledge base | S |
| C33 ✅ | Mermaid diagrams in Markdown: flowcharts and sequence diagrams drawn by Hermione itself (`domain/diagram.ts`, no Mermaid library), themed and described for screen readers; other kinds keep their text, and exports keep ```mermaid for Obsidian and GitHub. "Diagram" in the / menu | Architecture docs | S |
| C34 ✅ | Custom page templates and a template gallery | Faster writing | S |
| C35 ✅ | Page labels and private pages | Organisation and privacy | M |
| C36 ✅ | Export a page to PDF or Markdown | Share outside Hermione | S |

### Import, export and integrations

| # | Item | Why | Size |
| --- | --- | --- | --- |
| C37 ✅ | Import from Jira, Linear, Trello, GitHub Issues (CSV/JSON) | People switch only if moving is easy | L |
| C38 ✅ | Export everything to a Markdown folder (Obsidian-friendly) | No lock-in, a trust signal | M |
| C39 | GitHub link (your own token, stored in the Keychain): show commits and PRs by issue key, close on merge | Developers expect it | L |
| C40 ✅ | Reports: cycle time, lead time, cumulative flow, created vs resolved | Team leads buy for reports | L |

### Polish

| # | Item | Why | Size |
| --- | --- | --- | --- |
| C41 ✅ | Navigation chords (G then B for board…) and a shortcut editor | Keyboard-first | M |
| C42 ✅ | High-contrast theme; glass only on the frame, solid under text | Readability (research) | S |
| C43 ✅ | Daily digest notification (opt-in) | Gentle habit | S |
| C44 ✅ | French translation (Canada) and i18n groundwork: a Language choice in Appearance (Auto follows macOS), lang set before first paint, and the frame translated (nav, Appearance, right-click menu, shortcuts); other screens still English | Your home market | L |

## Phase D — Hermione AI 1.0

You train on RunPod once the base is ready; this phase makes the model worth
paying for.

| # | Item | Why | Size |
| --- | --- | --- | --- |
| D1 ✅ | Harder training data: vague references ("the Safari one", asking when several match), corrections, follow-ups, relative dates ("next friday", "end of week", "in two weeks") in `ml/generate_dataset.py` | Real requests are messy | M |
| D2 ✅ | Multi-turn web training data (search → read → answer with sources, or put what was found on an issue), one row per step | The AI + Web model | M |
| D3 ✅ | Evaluation with a pass mark and a comparison (`ml/eval.py --min-exact --compare`); CI checks the data and the scorer with no model (`ml/test_ml.py`) and that `tools.json` matches the app. Scoring a real model runs on the pod, in `ml/runpod.sh` | No silent regressions | M |
| D4 ✅ | RunPod one-command script (`ml/runpod.sh`): create data, score the base, train 2B and 4B, export, score against the pass mark, upload, write the model list for you to sign | Your training day is one command | M |
| D5 | Ship model 1: Hermione AI 2B (you train; app downloads via A3) | The headline Pro feature | S |
| D6 ✅ | Assistant shows its plan for multi-step work: each step in words, untick to leave one out, Apply / Cancel (a model's answer with 2+ changes, or any with 6+) | Trust (research) | M |
| D7 ✅ | Fields set by AI get a sparkle; hover shows the request that set them; a change by hand clears it | Transparency | S |
| D8 | Streamed replies | Feels faster | S |
| D9 ✅ | Drafting: retro, release notes, status update from real data (`draft` tool, written as a page) | Saves hours a sprint | M |
| D10 ✅ | "Catch me up": summary of a long issue thread or the week (`catch_up` tool) | Daily use | S |
| D11 | Semantic search with a small on-device embedding model | Find things without exact words | M |
| D12 ✅ | Auto-triage suggestions (labels, assignee, priority) on new issues: from the most similar issues and plain signals in the text, one click each, on the issue page for two weeks | Works with C1 | M |
| D13 | Voice input with whisper.cpp: hold ⌥ and talk | Hands-free capture | M |
| D14 ✅ | Opt-in local learning log (kept vs undone) to improve the next model: Settings → Assistant → Export training data, in `ml/train.py`'s format | Gets better with use, privately | S |
| D15 | Apple's on-device model as a free fallback on macOS 26+ | Free users get a taste of AI | M |
| D16 ✅ | Model manager: several models, pick by memory, delete | Flexibility | S |
| D17 ✅ | AI action log and limits: at most 25 changes per request, a plan above 5; Settings → Assistant shows recent actions | Safety | S |
| D18 | Optional hosted search relay (no setup for AI + Web) | Convenience worth paying for | M |

## Phase E — Sync between devices (v0.7)

| # | Item | Why | Size |
| --- | --- | --- | --- |
| E1 ✅ | Sync design and threat model ([`docs/decisions/004-sync.md`](decisions/004-sync.md)): Automerge documents in Rust with `workspace.json` as a projection, a repair step for merges, sealed and signed envelopes, keys and pairing, the relay's API, and what each attacker can and can't do. Three open questions for the owner at the end | Get security right first | S |
| E2 ✅ | Automerge document per project and per page in the Rust core: `crates/hermione-sync` turns a v3 file into a vault document, one per project and one per page body, writes only what changed, merges copies and gives the v3 file back; `packages/core/src/repair.ts` settles what two merged devices leave inconsistent. Tests merge three simulated devices in every order. The app switches to the documents when sync is turned on (E13) | Merging without conflicts | L |
| E3 ✅ | Encrypted change format: per-vault key, Ed25519 device signatures. `envelope.rs` seals each change with XChaCha20-Poly1305 under a per-document key and signs it; `exchange.rs` sends only what's new, numbered without gaps, and refuses tampered, foreign, revoked or forged envelopes one by one. Keys are kept in memory for now; the keychain comes with pairing (E5) | The relay can't read anything | L |
| E4 ✅ | Relay server (small Rust service), plus a Docker image for self-hosting: `crates/hermione-relay` (axum and SQLite) with sign-in by signed challenge, envelope upload and download checked for signature, signer and numbering, a changes feed, the device list with revoke, a watch socket and per-vault quotas; [`docs/relay.md`](relay.md) for running your own. Snapshots and attachments come with E11 and E10; the Pro check on the hosted relay waits on where it runs | Pro service; self-hostable for trust | L |
| E5 ✅ | Pair a device by QR code; 12-word recovery phrase; keys in the Keychain. `keys.rs` (the BIP-39 phrase, key boxes sealed for a device's signed box key or for the phrase) and `pairing.rs` (the invite link and QR code, the sealed hello and signed welcome, the six-digit code) in `crates/hermione-sync`; the relay's pairing mailbox, key boxes and recovery copy; `apps/desktop/src-tauri/src/keychain.rs`. The screens come with E13, when sync is switched on | Easy and private | M |
| E6 ✅ | Devices list with revoke. The trusted device list (names, signed box keys, revokes) lives in the vault document (`devices.rs`); removing a device prepares a new key epoch sealed for every device that stays and for the phrase (`exchange::Rotation`), applied once the relay accepts the revoke, which takes one per epoch. A removed device's earlier changes still open; nothing under a later key does. The screen comes with E13 | Lost laptop | S |
| E7 ✅ | Wi-Fi sync between nearby devices, with no relay or internet: `nearby.rs` in `crates/hermione-sync` (plain TCP and a UDP beacon, no new libraries in place of Iroh). Devices of a vault recognise each other's beacons by a tag from the vault key, prove who they are by signing each other's nonce, are checked against the trusted list, then swap the sealed envelopes each lacks, a third device's too, from an envelope log. The desktop app runs it while sync is on (`sync_commands.rs`): a beacon every 5 seconds, a listener, and an exchange with each device heard; edits sealed while the relay is out of reach upload once it's back. The envelope log lets go of a document's envelopes once a snapshot holds it. The status line says "Synced over Wi-Fi" when only nearby devices are reachable | Works without internet | M |
| E8 ✅ | Sync status icon: synced, syncing, offline (n waiting), error. `SyncStatusLine` in `apps/web/components/sync.tsx` replaces "Saved locally" in the app shell, fed by the desktop `sync_status` command | Calm, honest status | S |
| E9 ✅ | Side-by-side conflict view for pages: when changes to a page body arrive that were written at the same time as this device's, Automerge keeps both, and `Replica::receive` also notes each side's text (`PageConflict`); one of the two devices keeps both texts in the page's history marked `conflict` (`exchange::keep_conflicts`). The page shows a notice, and Compare puts the two sides next to each other | Never silently lose writing | M |
| E10 ✅ | Encrypted attachment sync, downloaded on demand: `blobs.rs` names a file by a keyed hash and seals it in 4 MiB parts; the relay stores parts (`/blobs/{name}/{part}`) and checks each one's signature and place without opening it; a device fetches them when the attachment is opened, and checks the whole against its name. The desktop sync uploads each file added and fetches one another device added when it's opened; once a day a device deletes from the relay attachments nothing has used for 30 days (`GET /blobs`, `DELETE /blobs/{name}`) | Phones have little space | M |
| E11 ✅ | History compaction and snapshots: `exchange::seal_snapshot` seals a whole document (every device's changes) as one envelope; the relay keeps the latest per document, drops the envelopes it holds and keeps each device's numbering apart so uploads carry on; the changes feed points a device that was away at the snapshot first. The envelope log for nearby sync drops what a snapshot holds too (`forget_through`) | Keeps files small over years | M |
| E12 ✅ | Convergence tests: `crates/hermione-sync/tests/convergence.rs` has three simulated devices make random edits (fields, typing, comments, labels, clashing new issues, deletes, page lines, page moves, order) and receive each other's envelopes late, shuffled and duplicated; they must end with the same workspace, and a reload must match. Six seeds in CI; `CONVERGENCE_SEEDS=300 cargo test --release --test convergence` for a long hunt | Sync bugs are the worst bugs | M |
| E13 ✅ | Move an existing workspace into sync (first device imports). `engine.rs` in `crates/hermione-sync` (create, join, recover, sync, compaction, a three-way merge for edits that race a sync write) and `apps/desktop/src-tauri/src/sync_commands.rs` (a 30-second loop against the relay, keys in the Keychain); Settings → Sync turns it on from this Mac, an invite link or the recovery phrase, shows the phrase with a three-word check, adds and removes devices | Smooth upgrade | S |

## Phase F — iPad and iPhone (v1.0)

| # | Item | Why | Size |
| --- | --- | --- | --- |
| F1 ✅ | Tauri iOS project on the shared core; builds in CI (`tauri.ios.conf.json`, `scripts/configure-ios.mjs`, `cargo check --target aarch64-apple-ios` in `ci.yml`) | One codebase | M |
| F2 ✅ | iPad layout: full left sidebar split in portrait and landscape, `UIRequiresFullScreen = false` multitasking, keyboard shortcuts and 40px+ touch targets | iPad first (research) | L |
| F3 ✅ | iPhone layout: compact top bar, slide-over sidebar drawer, and frosted bottom tab bar (`Today`, `Inbox`, `＋`, `Board`, `Search` in `components/mobile-nav.tsx`) | Phone-sized Hermione | L |
| F4 ✅ | Touch board: horizontal swipe to step status, touch-visible `Move to…` pill, and iOS bottom sheet (`components/board.tsx`) | Natural on glass | M |
| F5 ✅ | Share extension (`apps/desktop/ios/ShareExtension`, App Group `group.com.ansarbuilds.hermione`): links and text shared from Safari or any app drain into Triage (`apps/app/src/ios-sync.ts`) | Capture from any app | M |
| F6 ✅ | Widgets (`apps/desktop/ios/Widgets`): *Due Today* and *Sprint Progress* (`systemSmall` & `systemMedium`), updated live from workspace changes | Glanceable | M |
| F7 ✅ | Siri and Shortcuts (`apps/desktop/ios/App/HermioneIntents.swift`, `AppIntents`): *"Add a task/bug in Hermione"* and *"Show my day in Hermione"* | iOS-native | M |
| F8 ✅ | Local notifications for due work and daily digest (`desktop_commands.rs` requests iOS notification permission before delivery) | Parity with the Mac | S |
| F9 ✅ | Hermione AI on device (`HermioneNativeBridge.swift` + `tauriNet` routing to Apple `FoundationModels` `SystemLanguageModel` on iOS 26+, zero cloud calls) | Pro on the phone | L |
| F10 ✅ | In-app purchase subscription (`StoreKit` 2 monthly/yearly + restore in `HermioneNativeBridge.swift` & `plan-settings.tsx`, `Hermione.storekit`), hiding non-US external links per 3.1.1 / 3.1.3(b) | Apple requires it in Canada | M |
| F11 ✅ | App Store prep: `PrivacyInfo.xcprivacy` required-reason API manifest, `"Download model"` wording check, and [`docs/ios-release.md`](ios-release.md) review notes | Avoid rejection | S |
| F12 | TestFlight beta (upload archive with `pnpm --filter @hermione/desktop exec tauri ios build --export-method app-store-connect`) | Real-world testing | S |

## Phase G — Windows and Android

| # | Item | Why | Size |
| --- | --- | --- | --- |
| G1 | Windows code signing and installer | No SmartScreen warning | M |
| G2 | Windows polish: Ctrl shortcuts, title bar, file paths, model runtime (Ctrl shortcut labels done: every ⌘ shown is Ctrl off a Mac; the rest needs a Windows machine) | Feels native | M |
| G3 | Android build on the shared core | The rest of the phones | L |
| G4 | Google Play billing and widgets | Selling on Android | M |
| G5 | Linux AppImage or Flatpak (community-supported) | Open-source audience | S |

## Phase H — Launch and business

Parked until you say go; listed so nothing is forgotten.

| # | Item | Why | Size |
| --- | --- | --- | --- |
| H1 | Website: landing page, pricing, download, docs, changelog | Where people find it | M |
| H2 | Store (Polar or Paddle) and checkout link in the app | Taking money | S |
| H3 | Webhook that signs and emails licence keys after payment | No manual work per sale | M |
| H4 | Key refresh and a simple account page (cancel, receipts) | Self-service | M |
| H5 | Founder pricing for the first subscribers; 40% education discount | Early momentum | S |
| H6 | Privacy policy and terms (privacy policy drafted from what the code does, docs/privacy.md; needs the owner's details and a lawyer's review; terms wait on the store) | Required to sell | S |
| H7 | Trademark for name and logo (CIPO) | Protects "Hermione Pro" from forks | S |
| H8 | In-app "Send feedback" (email with diagnostics attached, user approves) | Support channel | S |
| H9 ✅ | Public roadmap and changelog (CHANGELOG.md from `node scripts/changelog.mjs`; plan.md is the roadmap) | Shows momentum | S |
| H10 | Launch: Product Hunt, Hacker News, Reddit, a demo video | Getting users | M |

## Quality, all the time

| # | Item | Why | Size |
| --- | --- | --- | --- |
| Q1 ✅ | Accessibility check every release: axe scans plus a VoiceOver walk-through (axe now checks WCAG 2.2 AA on every screen; the walk-through is in docs/release-checklist.md) | WCAG 2.2, and it's right | S each |
| Q2 ✅ | Screenshot comparison tests for key screens (`pnpm --filter @hermione/app visual`, 7 screens × 2 themes, made and compared on a Mac) | Catch visual breakage | M |
| Q3 | Core test coverage above 90% | The core is the product | ongoing |
| Q4 ✅ | Security review: content security policy, Tauri command allowlist, file paths, web fetches (docs/security-review.md; fixed DNS rebinding in page reads and in-window navigation to other schemes; tests guard the CSP and permissions) | Local apps still get attacked | M |
| Q5 ✅ | Backup restore drill in CI (core/restore-drill.test.ts: backup, export and Markdown zip, with today's record types) | Backups that don't restore are useless | S |
| Q6 ✅ | Performance budgets in CI (start time, board drag, 5k-issue list): core/perf-budget.test.ts and an e2e open-and-move budget | Speed is a feature | M |
| Q7 ✅ | Reduced motion, reduced transparency and larger text respected everywhere (e2e checks nothing moves with reduced motion and nothing scrolls sideways at the largest text; fixed the page toolbar and the assistant's smooth scroll) | Accessibility settings | S |
| Q8 ✅ | Dependency updates and licence checks monthly (scripts/licences.mjs in CI and on a monthly schedule; Dependabot monthly) | Safe supply chain | S |

## The first stretch of work

The order to start in:

1. **A2–A5:** bundle the model runtime and make downloads robust, so Hermione AI
   is ready the day your trained model is.
2. **A9–A13 and A16:** settings pages, empty states, tour, About, Privacy,
   performance.
3. **B1–B15:** the new core.
4. Then C in slices, D whenever a trained model is ready, then E and F.

## What needs you

| When | What |
| --- | --- |
| Any time | Back up `~/.hermione-license/` (signing key and your owner key) |
| Phase A | Apple Developer account (US$99/year) for signing (A6) |
| Phase D | RunPod training runs; publish the model files |
| Phase E | Somewhere to run the relay (about US$5/month to start) |
| Phase F | App Store Connect setup, TestFlight testers |
| Phase H | Store account, accountant, trademark filing |

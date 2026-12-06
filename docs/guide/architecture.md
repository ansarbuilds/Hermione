---
title: Architecture
description: How Hermione is built, from the React interface to the Rust shell, the shared core, the store, the assistant and the model runtime.
---

# Architecture

Hermione is one TypeScript, Rust, and Swift monorepo serving **macOS**, **iPadOS**, and **iOS**. The interface is React, every workspace rule lives in a shared TypeScript core, and the native shell is Tauri 2 in Rust — handling atomic storage, Automerge E2EE sync, on-device LLM inference, MCP tool serving, and native Apple platform integrations.

```mermaid
flowchart TB
  subgraph Clients["Clients (Mac, iPad & iPhone)"]
    UI["React + Vite UI (apps/app)<br/>Board · Backlog · Sprints · Roadmap · Wiki · Reports"]
    AS["Assistant Panel (⌘J)"]
    IOS["Native Swift Extensions (iPad & iPhone)<br/>Share Sheet · Widgets · App Intents · App Group"]
  end

  subgraph Core["packages/core (Shared TypeScript)"]
    R["Workspace Rules<br/>Validate · Apply · History · Automations · Undo"]
    EN["Built-in Engine<br/>Offline instant parser (<5 ms)"]
    EX["Tool Executor & Plans<br/>56 tools · Plan >5 · Max 25 · 1-click Undo"]
  end

  subgraph Shell["Tauri 2 Shell (Rust, apps/desktop)"]
    ST["hermione-store<br/>Atomic writes · 14 daily backups · Lock"]
    SY["hermione-sync<br/>Automerge CRDTs · E2EE · OS Keychain"]
    MD["Model Manager (macOS)<br/>Ed25519 + SHA-256 · llama-server"]
    MCP["Local MCP Socket (macOS)<br/>Claude Code · Antigravity · Cursor"]
    OS["Platform Bridges<br/>Spotlight · Notifications · Quick Capture"]
  end

  LL["llama-server (127.0.0.1)"] --> G[("Hermione AI 2B GGUF<br/>1.32 GB · Q4_K_M")]
  RL["hermione-relay (Rust + SQLite)<br/>Blind E2EE Relay · LAN or Cloudflare Tunnel"]

  UI --> R
  IOS --> SY
  AS --> EN --> EX --> R
  AS -. "not understood" .-> LL
  MCP --> EX
  R --> ST
  R --> SY
  SY <-->|"Sealed envelopes (HTTPS/WSS)"| RL
  MD --> LL
  UI --> OS
```

## The parts

| Path | Language | What it is |
| --- | --- | --- |
| `apps/app` | TypeScript, React, Vite | The interface the Mac app shows. Also runs in a browser tab with IndexedDB |
| `apps/web` | TypeScript, React | The components and actions `apps/app` reuses; still runs as the older Next.js version |
| `apps/desktop` | Rust, Tauri 2 | The Mac, iPad, iPhone (and Windows) shell: menus, Spotlight, quick capture, model runtime, MCP socket, sync engine |
| `apps/desktop/ios` | Swift, Objective-C | Native iPadOS & iOS extensions: Share Sheet (`ShareExtension`), Home/Lock Screen Widgets (`HermioneWidgets`), Siri/Shortcuts (`AppIntents`), and App Group bridge |
| `packages/domain` | TypeScript | The types: workspace, issue, page, sprint, workflow, permissions, the sample project |
| `packages/core` | TypeScript | Every rule for changing a workspace, the assistant, filters, reports, import and export, undo |
| `crates/hermione-store` | Rust | The data folder: atomic writes, daily backups, a lock so only one copy writes |
| `crates/hermione-sync` | Rust, Automerge | Live CRDT + E2EE sync engine: maps the workspace onto Automerge documents, seals envelopes with Keychain keys, merges offline edits |
| `crates/hermione-relay` | Rust, SQLite | Blind sync relay storing only encrypted envelopes and attachment chunks; runs via `launchd` + Cloudflare Tunnel ($0/mo) or Docker |
| `ml/` | Python, Bash | Data generator, QLoRA training, evaluation, GGUF export, the RunPod script |
| `scripts/` | Node | Licence and model-list signing, the changelog, licence checks, update manifests |

## One change, end to end

Every change, from a drag on the board or from the assistant, takes the same
path:

1. The interface calls an action with what changed, say "move HER-4 to *In
   review*".
2. `packages/core` loads the workspace, checks the change against the workflow's
   rules and permissions, applies it, records it in the issue's history, runs any
   automations, and works out an undo patch.
3. The workspace is written through the store. In the Mac app that's
   `hermione-store` in Rust: a temporary file, flushed, renamed over the old one,
   the folder flushed. In a browser it's IndexedDB.
4. The interface updates; the toast offers **Undo**.

Because both the board and the assistant go through step 2, the assistant can
never do something the interface wouldn't allow.

## The assistant

- **Tools:** `packages/core/src/assistant/tools.ts` defines the 54 workspace
  tools with JSON-schema arguments. The built-in engine, the model's tool list
  and the training data are all generated from it; CI fails if `ml/tools.json`
  drifts from it.
- **Built-in engine:** `engine.ts`, pattern rules for keys, statuses, people,
  dates, priorities, points, labels, sprints, pages, releases and every view.
  It reads a request clause by clause, remembers the previous answer for
  follow-ups and corrections, and runs the parts it understood, naming the rest.
  Answers offline, instantly. A 236-request corpus test guards it.
- **Model client:** `model.ts` talks to any OpenAI-compatible server
  (`/v1/chat/completions`, temperature 0.1) with the tools, the instructions in
  `prompt.ts` and the project context (including the open issue or page). It
  can call read tools (search, issue details, read a page, summaries) and see
  the results, up to four rounds, before answering. With web on, it runs up to
  three rounds of `web_search` / `read_web_page` too.
- **Executor:** `execute.ts` and `plan.ts` turn tool calls into ordinary
  workspace changes, enforce the limits (a plan above five changes, at most 25),
  and describe each step in words. Each answer becomes one named undo entry, and
  Undo under an answer reverts it only while nothing newer was saved. Why it
  works this way: `docs/decisions/005-assistant.md` in the repository.

## The model runtime

The Mac app bundles llama.cpp's `llama-server` (build `b12823`, pinned in
`apps/desktop/scripts/llama.json`) and only the libraries it links. When the
assistant needs the model, `models.rs` starts it on `127.0.0.1` on a free port
with `--jinja -c 8192 --no-webui`, waits for it to load, and stops it when it's
done. Models are listed in a `models.json` signed with Ed25519; the app checks
the signature with public keys compiled into both the Rust shell and the
TypeScript core (a test fails if they differ), then checks each file's SHA-256.

## Data

A workspace is one JSON document per data folder holding every project, plus
attachments as files. Every older format opens unchanged: `packages/core/fixtures/upgrade`
holds data folders written by each past version's own code, and a test opens
every one with the core, the file store and the Rust store on each change.

## What you can do across devices

| Capability | Mac | iPad | iPhone | External AI apps (MCP) |
| --- | --- | --- | --- | --- |
| Boards, backlog, sprints, roadmap, releases | Full (keyboard-first + drag) | Full (touch + swipe + Move sheet) | Full (compact mobile nav + swipe) | Read & mutate via 54 tools |
| Wiki pages (Markdown, Visual editor, Mermaid) | Full | Full | Full | Create, read, update, search |
| Reports, goals, burndown, cumulative flow | Full | Full | Full | Summarize & catch-up tools |
| End-to-end encrypted Automerge sync | Live (LAN + Relay) | Live (LAN + Relay) | Live (LAN + Relay) | Live via Mac workspace |
| On-device AI assistant (`⌘J`) | Built-in engine + Hermione AI 2B (`llama.cpp`) + BYO | Built-in instant engine | Built-in instant engine | Uses host app's own LLM |
| Native OS integrations | Spotlight, global Quick Capture (`⇧⌘Space`), menus | Share Sheet, Widgets, App Intents / Shortcuts | Share Sheet, Widgets, App Intents / Shortcuts | Private local socket (no API key) |
| Undo safety net | Every edit & AI answer | Every edit | Every edit | Every MCP tool call lands in Undo |
| Price | Free (Apache-2.0) | Free ($0, all features unlocked) | Free ($0, all features unlocked) | Free |

## Sync

`crates/hermione-sync` maps the workspace onto Automerge CRDT documents so your
Mac, iPad, and iPhone can edit the same project offline and merge without
conflicts. `crates/hermione-relay` forwards end-to-end encrypted envelopes when
devices aren't on the same Wi-Fi, seeing only ciphertext sizes and timestamps.
Full architecture, pairing sequence, and `$0/month` self-hosted setup:
[Sync across Mac, iPad & iPhone](sync.md).

## Decisions

The reasoning behind the big choices is in `docs/decisions/`: the stack, an
independent implementation (no code from any other product), moving the rules
into one core, and the sync design.

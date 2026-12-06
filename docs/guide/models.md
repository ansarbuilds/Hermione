---
title: Hermione AI models
description: The two models, how well they do, how they're downloaded, verified and run on your Mac, and what they can't do.
---

# Hermione AI models

Hermione AI is a small language model trained to do one job: turn what you type
in ⌘J into Hermione's own tool calls. It runs on your Mac with llama.cpp on the
Apple silicon GPU. Nothing you type goes anywhere.

| | Hermione AI 2B | Hermione AI + Web 2B |
| --- | --- | --- |
| For | Everything in your workspace, offline | The same, plus looking things up online |
| Tools it knows | All 54 (v2, 30 Nov 2026) | All 54, plus web search and reading pages (v2, 30 Nov 2026) |
| Exact match on unseen requests | **95.8%** (240 requests) | **96.7%** (240 requests) |
| Right tools, any arguments | 100% | 99.2% |
| Base model | Qwen3.5-2B | Qwen3.5-2B |
| Download | 1.32 GB, 4-bit | 1.32 GB, 4-bit |
| Memory while running | about 2 GB | about 2 GB |
| Licence | Apache-2.0 | Apache-2.0 |

Both are on Hugging Face at
[ansarbuilds/hermione-models](https://huggingface.co/ansarbuilds/hermione-models).

## How a request is routed

Every prompt you type in **⌘J** (or send from an external AI app via MCP) goes
through the same safety and validation pipeline:

```mermaid
flowchart LR
  U["You press ⌘J<br/>(or external MCP client)"] --> P{"Built-in engine<br/>(<5 ms, offline)"}
  P -->|"Matched"| EX["Tool Executor<br/>Plan if >5 · Max 25 · 1-click Undo"]
  P -->|"Looser / multi-step"| M{"Model backend"}
  M -->|"Offline (54 tools)"| M1["Hermione AI 2B v2<br/>1.32 GB · 95.8% exact"]
  M -->|"Web enabled (56 tools)"| M2["Hermione AI 2B + Web v2<br/>1.32 GB · 96.7% exact"]
  M -->|"Free BYO"| M3["Your Ollama / LM Studio<br/>or llama-server"]
  M1 & M2 & M3 --> EX
  EX --> R["packages/core<br/>Workflow rules & permissions"] --> S["hermione-store + hermione-sync"]
```

## Model benchmarks (v2 vs base vs 4B)

Every candidate model must clear an **85% exact-match release gate** on 240
unseen requests before it can be signed and published.

![Hermione AI v2 model benchmarks against the 85% release gate](img/model-benchmarks-v2.svg)

| Model | Tools | Exact match (240 unseen) | Right tool | Size (Q4_K_M) | Status |
| --- | --- | --- | --- | --- | --- |
| **Hermione AI 2B + Web v2** | 56 (54 workspace + 2 web) | **96.7%** | 99.2% | 1.32 GB | **Shipped** |
| **Hermione AI 2B v2** | 54 workspace | **95.8%** | **100%** | 1.32 GB | **Shipped** |
| Qwen3-4B (QLoRA) | 54 workspace | 74.8% | — | ~2.5 GB | Held back (<85% gate: template mismatch) |
| Qwen3.5-2B + Web (untrained base) | 56 | 52.1% | — | 1.32 GB | Baseline |
| Qwen3.5-2B (untrained base) | 54 | 42.5% | — | 1.32 GB | Baseline |

### Training & verification pipeline

| Stage | Detail |
| --- | --- |
| **Dataset** | 30,000 generated conversations per variant (28,800 train / 600 val / 600 test) from `packages/core/src/assistant/tools.ts` |
| **Fine-tuning** | Unsloth 4-bit QLoRA (`r=32`, ~0.98% trainable parameters) with response-only loss masking on Runpod A40 / L40S GPUs |
| **Export** | Merge LoRA → FP16 → GGUF → `Q4_K_M` quantization via CUDA-built `llama.cpp` |
| **Release gate** | Deterministic eval (`temperature=0`); must clear 85% exact match |
| **Distribution** | Hosted on Hugging Face; `models.json` signed offline with Ed25519; every download SHA-256 verified |

## How good is it?

*The breakdown below is from the first Hermione AI 2B (19 workspace tools,
92.6% exact). Version 2 was trained on every tool and scores 95.8% exact and
100% right tool on 240 unseen requests, against 42.5% for the untrained model.*

The test is strict. 500 requests the model never saw in training, in projects
with different people, workflows and issue keys. A request counts only if the
model makes exactly the right calls with exactly the right arguments, the right
issue keys, the right status name, the right date.

![Exact match by kind of request, base vs trained](img/eval-by-kind.svg)

Fine-tuning took the base model from 47.2% to 92.6% exact. The biggest gains are
where a general model doesn't know Hermione's conventions: creating issues (4 of
70 right before, 61 after), writing pages (1 of 14 → 14 of 14), moving issues into
sprints (1 → 13 of 14), several requests in one sentence (3 → 16 of 19).

**Where it still slips:** relative due dates ("next monday" a day off, 9 of 15
right), "this sprint" written as the sprint's name instead of `current`, and some
vague requests. That's why big changes show as a [plan](assistant.md#plans-before-big-changes)
you can untick, and everything can be undone.

## Getting it

1. **Settings → Plan:** activate Hermione Pro (see [Pro](pro.md)).
2. **Settings → Assistant → Hermione AI → Download model.**

The download can be paused and resumed. When it finishes, Hermione:

1. checks the list of models it downloaded from GitHub is signed with
   Hermione's Ed25519 key, whose public half is built into the app;
2. checks the file's SHA-256 against that signed list, and refuses it if they
   differ;
3. starts the `llama-server` that ships inside the app, on `127.0.0.1` only, on a
   free port, with an 8,192-token context, and stops it when it's not needed.

A model that's too big for your Mac's memory is marked so before you download
it.

![Settings → Assistant](../screenshots/full/settings-assistant-light.webp)

## Using your own copy

The files are Apache-2.0. You can run them in any llama.cpp-based app (Ollama,
LM Studio) and point Hermione at it under **Settings → Assistant → Your model**,
which is free:

```bash
llama-server -m hermione-2b-v2-Q4_K_M.gguf --jinja -c 8192 --port 8080
```

Then the address `http://127.0.0.1:8080`, **Test connection**, **Save**.

## What the model sees

For each request: the instructions (`packages/core/src/assistant/prompt.ts`), the
tool list, and a plain-text description of the project built by `contextFor` in
`packages/core/src/assistant/execute.ts`: today's date and weekday, who you are,
the issue or page on screen, the statuses, people, sprints, labels, releases and
goals, and one line per issue (up to 250) with its key, summary, status, priority,
assignee, points, due date, labels, parent and type. Then the last eight turns of
the conversation and your sentence. It never leaves your Mac. It answers with tool calls, which Hermione checks against the
workflow's rules and the limits before anything changes.

## The 4B model that wasn't released

A 4B model (from Qwen3-4B-Instruct-2507) was trained the same way and scored
74.8%, under the 85% release gate, so it wasn't published. Most of its misses
were answers that were right but came back in a shape the server didn't turn into
tool calls (Qwen3-4B writes `<tool_call>` blocks its chat template doesn't
round-trip), so the next step is fixing how it's served, not more training.

## Limits

- It knows Hermione's tools and nothing else well. Outside them it's a 2B model.
- English only, for now.
- It doesn't remember past conversations beyond the last few turns.
- It can be wrong. Plans, confirmations and undo are there for that.

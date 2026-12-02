---
license: apache-2.0
language:
  - en
base_model: Qwen/Qwen3.5-2B
pipeline_tag: text-generation
library_name: gguf
tags:
  - gguf
  - llama.cpp
  - tool-calling
  - function-calling
  - on-device
  - qlora
  - project-management
  - hermione
model-index:
  - name: hermione-2b
    results:
      - task:
          type: text-generation
          name: Tool calling (exact match)
        dataset:
          type: custom
          name: Hermione held-out requests (240)
        metrics:
          - type: accuracy
            name: Exact tool calls and arguments
            value: 95.8
          - type: accuracy
            name: Right tools, any arguments
            value: 100.0
---

# Hermione models

Two small models that run [Hermione](https://ansarbuilds.dev/p/hermione/), a
local-first project workspace for macOS (issues, a board, sprints and a
handbook). You type what you want, "create a bug for @priya due friday" or
"plan the next sprint with 20 points", and the model turns it into Hermione's
own tool calls. It runs on your Mac through llama.cpp. Your workspace never
leaves the machine.

| File | Model | What it does | Exact match | Right tools | Size |
| --- | --- | --- | --- | --- | --- |
| `hermione-2b-v2-Q4_K_M.gguf` | **Hermione AI 2B** (recommended) | All 54 workspace tools, offline | **95.8%** | 100% | 1.32 GB |
| `hermione-2b-web-v2-Q4_K_M.gguf` | **Hermione AI + Web 2B** | The same, plus `web_search` and `read_web_page` | **96.7%** | 99.2% | 1.32 GB |

These are version 2 (30 November 2026), which Hermione 0.4.0+ downloads. The
version 1 files (`hermione-2b-Q4_K_M.gguf`, `hermione-2b-web-Q4_K_M.gguf`)
knew the first 19 tools and stay here so older lists keep working.

Both are [Qwen3.5-2B](https://huggingface.co/Qwen/Qwen3.5-2B) fine-tuned with
QLoRA, merged, and quantised to 4-bit `Q4_K_M`. Apache-2.0, like the base model
and the app.

## Results

Scored on 240 held-out requests the model never saw in training, generated from
projects with different people, workflows and issue keys. A request counts only
when the model makes exactly the calls wanted with exactly the right arguments.
Comment text is free text, so only where a comment goes is scored. Each model is
shown the tool list Hermione sends it (see **Tools** below), not the whole
catalogue.

| | Qwen3.5-2B, as released | Hermione AI 2B | Change |
| --- | --- | --- | --- |
| Exact match | 42.5% | **95.8%** | +53.3 points |
| Right tools | 71.2% | **100%** | +28.8 points |

| | Qwen3.5-2B, as released | Hermione AI + Web 2B | Change |
| --- | --- | --- | --- |
| Exact match | 52.1% | **96.7%** | +44.6 points |
| Right tools | 76.7% | **99.2%** | +22.5 points |

Version 1 scored 92.6% and 91.2% on an older, 500-request set that covered only
19 tools, so the numbers aren't directly comparable.

**Where it still slips:** relative due dates ("in two weeks" landing a day or
two off), opening a page by name, and "move to backlog" read as the sprint
backlog instead of the status. Hermione shows every multi-step change as a plan
you can untick before anything happens, and every change can be undone.

## Use it

### In Hermione

**Settings → Assistant → Hermione AI → Download model.** The app downloads the
file once, checks its SHA-256 against a list signed with Hermione's Ed25519 key,
and runs it with the llama.cpp runtime built into the app. Nothing to install.

### With llama.cpp

```bash
llama-server -m hermione-2b-v2-Q4_K_M.gguf --jinja -c 8192 --port 8080
```

Then send OpenAI-style requests with Hermione's tool list
([`ml/tools.json`](https://github.com/ansarbuilds/Hermione/blob/main/ml/tools.json)) and
the system prompt from
[`packages/core/src/assistant/prompt.ts`](https://github.com/ansarbuilds/Hermione/blob/main/packages/core/src/assistant/prompt.ts),
followed by a short description of the project (statuses, people, open issues).
The model is trained on exactly that shape; it is not a general chat model.

```json
{
  "model": "hermione",
  "temperature": 0.1,
  "tools": ["…the tools from ml/tools.json…"],
  "messages": [
    { "role": "system", "content": "You are Hermione's assistant… Project HER. Statuses: To do, In progress, In review, Done. People: @priya, @noah…" },
    { "role": "user", "content": "create a bug: export button does nothing, high priority, for @noah due friday" }
  ]
}
```

Answer:

```json
{ "tool_calls": [{ "function": { "name": "create_issue", "arguments": { "summary": "Export button does nothing", "type": "bug", "priority": "high", "assignee": "noah", "due": "2026-12-04" } } }] }
```

Ollama and LM Studio load the same GGUF.

## Tools

54 workspace tools: issues (create, update, clone, rank, link, triage, log work,
watch, vote, archive, delete and restore), comments, sprints, releases, goals,
pages (write, edit, read, search, move, archive, privacy, turn into issues),
labels, saved views, recurring issues, WIP limits and the app's look. The web
model adds `web_search` and `read_web_page`.

Hermione doesn't send all 54 every time. It always sends 7 core tools
(`navigate`, `search_issues`, `summarize`, `issue_details`, `create_issue`,
`update_issues`, `comment`) plus any group whose words appear in the
conversation, which halves the prompt. The models are trained on exactly those
lists. The schemas and the rule live in
`packages/core/src/assistant/tools.ts` and are exported with `pnpm ai:schema`.

## Training

| | |
| --- | --- |
| Base | `unsloth/Qwen3.5-2B` |
| Method | QLoRA with Unsloth and TRL: rank 32, alpha 32, learning rate 2e-4, cosine schedule, 16 examples a step, 1 epoch, 8,704-token context, packed |
| Data | 12,000 synthetic conversations per model from [`ml/generate_dataset.py`](https://github.com/ansarbuilds/Hermione/blob/main/ml/generate_dataset.py): random projects (people, workflows, sprints, issues), requests written the way people type, follow-ups and corrections, look-before-you-answer reads, vague requests that should get a question back, refusals, and chat that needs no tool. No personal or customer data. |
| Export | merged, converted with llama.cpp, quantised to `Q4_K_M` |
| Release gate | 85% exact match on the held-out set, or nothing is published |
| Hardware and cost | RunPod: one RTX 4090 (2B) and one RTX 3090 (+ Web), about an hour of training each, about $1.30 together. Version 1 used A40, L40S and H100 pods for $17.35 ($19.06 total GPU spend across all runs). |

A 4B variant (Qwen3-4B-Instruct-2507) was trained the same way and scored 74.8%.
It was not published. Most of its misses were tool calls that `llama-server`
did not parse out of that model's chat template, not wrong answers. Hermione
0.4.0+ now reads tool calls written as text, but the 4B hasn't been retrained or
rescored since.

The whole kit is in the app's repository: generate data, train on RunPod
([`ml/POD.md`](https://github.com/ansarbuilds/Hermione/blob/main/ml/POD.md)) or on
a MacBook with MLX
([`docs/training-on-a-mac.md`](https://github.com/ansarbuilds/Hermione/blob/main/docs/training-on-a-mac.md)),
evaluate, export.

## Checksums

| File | Bytes | SHA-256 |
| --- | --- | --- |
| `hermione-2b-v2-Q4_K_M.gguf` | 1,322,976,000 | `136b7e48470cf1c17af7243e79f13471845c32ca8b7002c8d664da6ed5f6c393` |
| `hermione-2b-web-v2-Q4_K_M.gguf` | 1,322,976,000 | `1bb86fea66a70c6c9a0fb4bd9b2896a128bc324c82c5a7e52929762f0185ed6d` |
| `hermione-2b-Q4_K_M.gguf` (v1) | 1,322,976,000 | `148e81e62688945996bc974bd167b585104798b94e4e90ab88a92e13db394463` |
| `hermione-2b-web-Q4_K_M.gguf` (v1) | 1,322,976,000 | `e61001664bceb1b98c5d9b03df8a6ddc51fe3a8160dd0532a50dc69c479e1cdc` |

## Limits

- Built for Hermione's tools and prompt. Outside that it is a 2B model and
  answers like one.
- English only.
- Dates are worked out from the "today" in the prompt; give it one.
- The web model sends search words, never workspace content, to the search
  engine you configure (your own SearXNG, or Brave). It can still be wrong about
  what it reads; it names its sources so you can check.

## Licence

Apache-2.0. Qwen3.5-2B is Apache-2.0 by the Qwen team. Hermione is not
affiliated with Atlassian; Jira and Confluence are their trademarks.

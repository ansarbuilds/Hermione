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
          name: Hermione held-out requests (500)
        metrics:
          - type: accuracy
            name: Exact tool calls and arguments
            value: 92.6
          - type: accuracy
            name: Right tools, any arguments
            value: 97.2
---

# Hermione models

Two small models that run [Hermione](https://ansarbuilds.dev/hermione/), a
local-first project workspace for macOS (issues, a board, sprints and a
handbook). You type what you want, "create a bug for @priya due friday" or
"plan the next sprint with 20 points", and the model turns it into Hermione's
own tool calls. It runs on your Mac through llama.cpp. Your workspace never
leaves the machine.

| File | Model | What it does | Exact match | Right tools | Size |
| --- | --- | --- | --- | --- | --- |
| `hermione-2b-Q4_K_M.gguf` | **Hermione AI 2B** (recommended) | The 19 workspace tools, offline | **92.6%** | 97.2% | 1.32 GB |
| `hermione-2b-web-Q4_K_M.gguf` | **Hermione AI + Web 2B** | The same, plus `web_search` and `read_web_page` | **91.2%** | 96.2% | 1.32 GB |

Both are [Qwen3.5-2B](https://huggingface.co/Qwen/Qwen3.5-2B) fine-tuned with
QLoRA, merged, and quantised to 4-bit `Q4_K_M`. Apache-2.0, like the base model
and the app.

## Results

Scored on 500 held-out requests the model never saw in training, generated from
projects with different people, workflows and issue keys. A request counts only
when the model makes exactly the calls wanted with exactly the right arguments.
Comment text is free text, so only where a comment goes is scored.

| | Qwen3.5-2B, as released | Hermione AI 2B | Change |
| --- | --- | --- | --- |
| Exact match | 47.2% | **92.6%** | +45.4 points |
| Right tools | 84.4% | **97.2%** | +12.8 points |

| | Qwen3.5-2B, as released | Hermione AI + Web 2B | Change |
| --- | --- | --- | --- |
| Exact match | 45.0% | **91.2%** | +46.2 points |
| Right tools | 85.4% | **96.2%** | +10.8 points |

### By kind of request (Hermione AI 2B)

| Request | Base | Trained | | Request | Base | Trained |
| --- | --- | --- | --- | --- | --- | --- |
| Create an issue | 4/70 | 61/70 | | Catch up on what changed | 3/18 | 17/18 |
| Move issues | 34/42 | 42/42 | | Correct the last request | 6/17 | 17/17 |
| Search issues | 20/39 | 37/39 | | Edit text | 11/17 | 15/17 |
| Follow-up ("and make it urgent") | 8/28 | 25/28 | | Priority | 9/15 | 15/15 |
| Assign | 9/28 | 28/28 | | Due dates | 7/15 | 9/15 |
| Vague requests | 6/27 | 22/27 | | Write a page | 1/14 | 14/14 |
| Plan a sprint | 15/22 | 19/22 | | Move into a sprint | 1/14 | 13/14 |
| Summarise | 17/21 | 21/21 | | Comment | 13/13 | 13/13 |
| Several requests at once | 3/19 | 16/19 | | Draft a retro or release notes | 8/10 | 10/10 |
| Go to a view | 15/18 | 18/18 | | Ask a question back when unclear | 9/10 | 9/10 |

The web model adds web lookups (7/8, base 2/8) and answering from research with
the source named (31/33, base 5/33).

**Trained tool set:** the first 19 workspace tools (plus 2 web tools). The app
now has 54. Requests for the newer tools (pages, releases, goals, labels, log
work, rank, clone and more) are answered by the built-in engine. This model
doesn't call those tools until it's retrained (`docs/ai-assistant.md`, "Next
training run").

**Where it still slips:** relative due dates ("next monday" landing a day off),
"this sprint" written as the sprint's name instead of `current`, and some vague
requests. Hermione shows every multi-step change as a plan you can untick before
anything happens, and every change can be undone.

## Use it

### In Hermione

**Settings → Assistant → Hermione AI → Download model.** The app downloads the
file once, checks its SHA-256 against a list signed with Hermione's Ed25519 key,
and runs it with the llama.cpp runtime built into the app. Nothing to install.

### With llama.cpp

```bash
llama-server -m hermione-2b-Q4_K_M.gguf --jinja -c 8192 --port 8080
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
  "tools": ["…the tools from ml/tools.json (the published model knows the first 19)…"],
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

`navigate`, `set_theme`, `set_accent`, `set_density`, `set_text_size`,
`toggle_sidebar`, `search_issues`, `summarize`, `create_issue`, `update_issues`,
`comment`, `create_sprint`, `plan_sprint`, `start_sprint`, `complete_sprint`,
`create_page`, `draft`, `catch_up`, `archive_issues`. The web model adds
`web_search` and `read_web_page`. The schemas live in one file in the app
(`packages/core/src/assistant/tools.ts`) and are exported for training with
`pnpm ai:schema`, so the model is trained on the exact tools it calls.

## Training

| | |
| --- | --- |
| Base | `unsloth/Qwen3.5-2B` |
| Method | QLoRA with Unsloth and TRL: rank 32, alpha 32, learning rate 2e-4, cosine schedule, batch 8, 1 epoch, 4,096-token context |
| Data | 30,000 synthetic conversations per model from [`ml/generate_dataset.py`](https://github.com/ansarbuilds/Hermione/blob/main/ml/generate_dataset.py): random projects (people, workflows, sprints, issues), requests written the way people type, follow-ups and corrections, vague requests that should get a question back, and chat that needs no tool. No personal or customer data. |
| Export | merged, converted with llama.cpp, quantised to `Q4_K_M` |
| Release gate | 85% exact match on the held-out set, or nothing is published |
| Hardware and cost | RunPod: A40, L40S and H100 SXM pods, $17.35 of GPU time for all three runs |

A 4B variant (Qwen3-4B-Instruct-2507) was trained the same way and scored 74.8%.
It was not published. Most of its misses were tool calls that `llama-server`
did not parse out of that model's chat template, not wrong answers, so the fix
is in serving, not training.

The whole kit is in the app's repository: generate data, train on RunPod
([`ml/POD.md`](https://github.com/ansarbuilds/Hermione/blob/main/ml/POD.md)) or on
a MacBook with MLX
([`docs/training-on-a-mac.md`](https://github.com/ansarbuilds/Hermione/blob/main/docs/training-on-a-mac.md)),
evaluate, export.

## Checksums

| File | Bytes | SHA-256 |
| --- | --- | --- |
| `hermione-2b-Q4_K_M.gguf` | 1,322,976,000 | `148e81e62688945996bc974bd167b585104798b94e4e90ab88a92e13db394463` |
| `hermione-2b-web-Q4_K_M.gguf` | 1,322,976,000 | `e61001664bceb1b98c5d9b03df8a6ddc51fe3a8160dd0532a50dc69c479e1cdc` |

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

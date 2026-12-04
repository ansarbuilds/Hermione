# How Hermione Was Built — A Visual Guide

Hermione is a local-first project workspace for your Mac (issues, kanban board, sprints, roadmap, and a handbook of pages) with a **private AI assistant that runs completely on your own computer**.

This guide explains everything we built — what the app does, how the AI models were trained from scratch on rented cloud GPUs, what terms like **CUDA**, **`llama.cpp`**, **`.gguf`**, and **LoRA** actually mean, what every single dollar went toward, and how you can start using Hermione today.

<p align="center">
  <img src="screenshots/board-light.jpg" alt="Hermione sprint board in light mode" width="49%">
  <img src="screenshots/board-dark.jpg" alt="Hermione sprint board in dark mode" width="49%">
</p>

---

## 1. What Hermione Is (and Why We Built It)

Most teams track work in Jira and write docs in Confluence. Both are cloud-hosted, slow when your internet drops, and charge per seat forever. Hermione rebuilds those familiar workflows — boards, backlogs, sprints, burndown charts, epics, releases, and a full Markdown handbook — as a **fast, native app where everything lives in a single file on your machine**.

Then we added **⌘J — an AI assistant** that can actually *operate* your workspace:
- *"Create a bug for @priya due Friday: fix login on Safari, 5 points"*
- *"Pull ONB-2 into this sprint"*
- *"Plan the next sprint with 25 points max"*
- *"Draft release notes for v0.2.0"*

<p align="center">
  <img src="screenshots/home-light.jpg" alt="Hermione Home dashboard" width="49%">
  <img src="screenshots/issue-dark.jpg" alt="Hermione issue view with details and history" width="49%">
</p>

<p align="center">
  <img src="screenshots/sprints-light.jpg" alt="Hermione sprint planning and burndown chart" width="49%">
  <img src="screenshots/page-dark.jpg" alt="Hermione handbook page in dark mode" width="49%">
</p>

### Why train our own tiny AI model instead of calling ChatGPT or Claude?

1. **100% private & offline:** Your issues, notes, and workspace never leave your Mac.
2. **Zero per-message API bills:** Once you download the ~1.3 GB model file once, you can ask it 10,000 questions for \$0.
3. **Tailored for Hermione:** A small 2-billion-parameter model trained specifically on Hermione's 56 tools (54 workspace + 2 web) is faster and more accurate at Hermione's exact format than a general-purpose model 10× its size.

---

## 2. The Core Concepts in Plain English

If you've never trained an AI model before, here are the five building blocks we used:

### What is CUDA? Is it on my Mac?
- **CUDA** is NVIDIA's software engine that lets AI code run thousands of math operations at the same time on an NVIDIA graphics card (GPU) instead of slowly one-by-one on a regular CPU.
- **No — CUDA is not on a Mac.** Modern Macs use Apple Silicon chips (M1/M2/M3/M4), which use Apple's **Metal** instead of CUDA.
- That's why we **rented NVIDIA GPUs in the cloud (Runpod)** for the heavy training work using CUDA, then exported a compact model file so your Mac can **run** it locally using Apple Metal.

### What is `llama.cpp` and what is a `.gguf` file?
- **`llama.cpp`** is a lightweight C++ engine that runs AI models directly on a normal laptop — no Python, no Docker, no cloud server needed.
- **`.gguf`** is the single compressed file format `llama.cpp` reads. Think of it like an `.mp3` for audio: our trained 2B model starts at ~4 GB in full precision, and **4-bit quantization (`Q4_K_M`)** shrinks it to **1.32 GB** with almost zero loss in accuracy so it fits easily in an 8 GB Mac's memory.

### What is LoRA fine-tuning?
- Training an AI model from scratch takes millions of dollars. Instead, we start with a smart open-source generalist (**`Qwen3.5-2B`**, Apache-2.0 licensed) that already understands English and basic tool calling.
- **LoRA (Low-Rank Adaptation)** attaches a tiny layer of trainable "sticky notes" — less than **1%** of the model's size (21.8 million parameters out of 2.23 billion) — and only updates those sticky notes while teaching it Hermione's exact rules.
- When training finishes, we **merge** those sticky notes permanently into the model and compress it into a `.gguf` file.

---

## 3. How the Training Pipeline Works

```mermaid
flowchart LR
    A["1. Generate 30,000<br/>Hermione flashcards<br/>(generate_dataset.py)"] --> B["2. Baseline exam<br/>500 unseen requests<br/>(45–47% exact)"]
    B --> C["3. Fine-tune with LoRA<br/>on Runpod NVIDIA GPU<br/>(Unsloth + CUDA)"]
    C --> D["4. Merge & compress<br/>to 1.32 GB .gguf<br/>(llama.cpp Q4_K_M)"]
    D --> E["5. Final exam<br/>500 unseen requests<br/>(Pass mark: 85%+)"]
    E -->|">= 85% PASS"| F["6. Upload to Hugging Face<br/>& sign manifest on Mac"]
    E -->|"< 85% BLOCK"| G["Held back<br/>(never published)"]
    F --> H["7. Hermione on Mac<br/>downloads once & runs<br/>locally via Apple Metal"]
```

### Real before-and-after examples from our actual test logs

Before training, the base `Qwen3.5-2B` model only got **47.2%** of 500 Hermione requests *exactly* right. Here are real misses from our baseline run vs what the trained model learned:

| What the user typed | What the untrained base model did (wrong) | What Hermione needs (trained model gets right) |
| --- | --- | --- |
| `"and give it to Lucas"` | `update_issues(keys=["WEB-26"], assignee="@lucas")` *(extra `@`)* | `update_issues(keys=["WEB-26"], assignee="lucas")` |
| `"pull ONB-2 into this sprint"` | `plan_sprint(keys=["ONB-2"], sprint="current")` *(wrong tool)* | `update_issues(keys=["ONB-2"], sprint="current")` |
| `"her-4 is 5 points"` | `search_issues(text="HER-4")` *(searched instead of updating)* | `update_issues(keys=["HER-4"], points=5)` |
| `"are we on track? please"` | `summarize(scope="project")` *(wrong scope)* | `summarize(scope="sprint")` |
| `"hey, create a doc: interview questions"` | `draft(kind="retro")` *(wrong tool)* | `create_page(title="Interview questions")` |

After 1 full epoch (1,800 steps over 28,800 training examples), validation loss plunged from **`0.228` → `0.0056`**, and exact-match accuracy jumped from **47.2% → 92.6%**.

---

## 4. The Models We Trained

We trained two generations of 2B models plus an experimental 4B run. Every model faced a strict held-out exam on requests it had never seen during training, with an automatic **85% exact-match gate**. On November 30, 2026, both 2B models were retrained (`v2`) across **all 54 workspace tools** (plus 2 web tools):

| Model | Base Model | Purpose | File Size | Base Score | Trained Exact | Right Tools | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **`hermione-2b-v2`** *(Recommended)* | `unsloth/Qwen3.5-2B` | Offline workspace assistant (all 54 tools), runs on 8 GB+ Macs | 1.32 GB | 42.5% | **95.8%** (+53.3 pts) | **100.0%** | **Live on Hugging Face** (v1: 92.6% on 19 tools) |
| **`hermione-2b-web-v2`** | `unsloth/Qwen3.5-2B` | Workspace assistant + web search & page reading (56 tools), 8 GB+ Macs | 1.32 GB | 52.1% | **96.7%** (+44.6 pts) | **99.2%** | **Live on Hugging Face** (v1: 91.2% on 21 tools) |
| **`hermione-4b`** | `Qwen/Qwen3-4B-Instruct-2507` | Larger offline assistant for 16 GB+ Macs | 2.40 GB | 46.4% | **74.8%** (+28.4 pts) | 76.8% | **Held back** (< 85% gate) |

- **Where the live models are hosted:** [huggingface.co/ansarbuilds/hermione-models](https://huggingface.co/ansarbuilds/hermione-models)
- **Why `hermione-4b` was held back:** On 23% of test prompts, `Qwen3-4B-Instruct-2507` emitted malformed closing tags (`</tool_call>\n\n</tool_call>`) due to a chat-template formatting mismatch — not a data problem (both 2B models scored >91% on the exact same dataset). Our pass-mark guard automatically blocked it from publishing.
- **`hermione-4b-web`:** Deferred until we fix the Qwen3-4B template issue.

---

## 5. Which GPUs We Used (and Why We Switched)

We ran everything on **Runpod Secure Cloud** pods directly from the terminal using `runpodctl` and SSH, terminating every pod immediately after its model uploaded so we never paid for idle GPUs:

| Stage | GPU | VRAM | Price/hr | Speed | What it trained | Why we moved on |
| --- | --- | --- | --- | --- | --- | --- |
| **Pod 1** | **NVIDIA A40** | 48 GB | \$0.59/hr | ~7.0 s/step | Smoke test + **`hermione-2b`** (92.6% PASS) | Reliable & cheap, but slow for `Qwen3.5` (~3.7h/model) |
| **Pod 2** | **NVIDIA L40S** | 48 GB | \$1.09/hr | ~4.8 s/step | **`hermione-2b-web`** (91.2% PASS) | 45% faster (~2.5h/model), wanted even faster for 4B |
| **Pod 3** | **NVIDIA H100 SXM** | 80 GB | \$4.39/hr | ~2.6 s/step | **`hermione-4b`** (74.8% held back) | Nearly 3× faster than A40 (~1.4h for 4B) |

### Six real bugs we caught and fixed during live GPU runs
Training on real cloud GPUs always uncovers things local unit tests miss. Our smoke test and live monitoring caught 6 real issues — all fixed and committed back to the repo:
1. **`llama-server` build order:** `runpod.sh` tried to score the base model before `export_gguf.sh` built `llama.cpp`. Fixed with `--setup-only`.
2. **Linux `shasum` & Hugging Face CLI:** Replaced macOS `shasum` with portable `sha256sum`, and switched from deprecated `huggingface-cli` to `HfApi().upload_file()`.
3. **Ubuntu 24.04 PEP 668:** System `pip` blocked installs without `PIP_BREAK_SYSTEM_PACKAGES=1`.
4. **`llama.cpp` overwriting CUDA PyTorch:** `llama.cpp`'s requirements file silently installed CPU-only PyTorch and downgraded `transformers`, AND `/usr/local/cuda/bin` wasn't on non-login SSH `PATH`. Fixed both so `llama.cpp` compiles with CUDA and leaves CUDA PyTorch untouched.
5. **PyArrow `null`-key schema bloat:** `Dataset.from_list` unioned every nested tool schema into one Arrow table, padding every tool with `null` keys and bloating prompts past 4,096 tokens. Fixed by rendering chat templates in Python first.
6. **Post-CUDA fork deadlock on 26-vCPU H100:** `datasets.map(num_proc=8)` deadlocked after CUDA initialization. Fixed with `dataset_num_proc=1` and `num_proc=1`.

---

## 6. Total Cost Breakdown

Every dollar spent building both the Hermione application and its trained AI models:

| Category | Item | Cost |
| --- | --- | --- |
| **App + ML engineering** | Claude Code (Opus 5.5 — 442m API time, 709m wall time) | **\$271.31** |
| **Cloud GPU training** | Runpod (A40 + L40S + H100 SXM + RTX 4090/3090 across v1 & v2 runs) | **\$19.06** |
| **Total build cost** | **App + desktop packaging + v1 & v2 shipped AI models** | **\$290.37** |

*(With \$0.71 of Runpod credit remaining in the account, and \$0/hr currently billing.)*

---

## 7. How Anyone Can Use Hermione Today

### Option A: Download the Mac app directly
1. Download `Hermione_0.4.3_aarch64.dmg` from [GitHub Releases](https://github.com/ansarbuilds/Hermione/releases).
2. Drag **Hermione** to Applications and right-click → **Open** the first time.
3. Open **Settings → Assistant** and click **Download** on **Hermione AI 2B** (1.32 GB) — it downloads from Hugging Face, verifies the Ed25519 signature & SHA-256 hash automatically, and runs locally on your Mac.

### Option B: Ask your AI coding agent (Claude Code, Codex, Gemini, or Cursor) to clone and run it
Paste this directly into Claude Code, Codex, Gemini, or Cursor:

> Clone `https://github.com/ansarbuilds/Hermione.git`, run `pnpm install`, and start Hermione locally with `pnpm desktop` (for the native Mac/Windows app) or `pnpm dev` (for the browser version at `http://localhost:5173`).

---

## 8. What's Next

1. **30-day daily dogfooding:** Use `hermione-2b` and `hermione-2b-web` daily for real projects and collect any real-world phrasings the model misses into `ml/generate_dataset.py`.
2. **Fix and ship `hermione-4b` & `hermione-4b-web`:** Align the Qwen3-4B chat template / `<tool_call>` stop tokens so 4B clears 90%+ for 16 GB+ Macs.
3. **End-to-end encrypted sync (`hermione-sync` + `hermione-relay`):** Turn on the Automerge CRDT sync engine already scaffolded in `crates/`.
4. **iPhone & iPad companion app:** Same local-first workspace synced to mobile.

For full engineering internals, tool schemas, and exact evaluation tables, read the **[Technical Deep Dive](technical-deep-dive.md)**.

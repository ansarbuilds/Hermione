# Hermione: Technical Architecture & Model Training Deep Dive

This document is the engineering reference for Hermione's local-first desktop/web architecture, its 56-tool local AI assistant and MCP bridge, the end-to-end Runpod GPU fine-tuning and quantization pipeline, exact evaluation results, production failure modes fixed during training, and self-hosting / agentic setup instructions.

---

## 1. System Architecture

Hermione is an Apache-2.0 local-first project workspace (issues, kanban board, sprints, roadmap, releases, and a Markdown handbook) built from a single TypeScript + Rust monorepo.

```mermaid
flowchart TB
    subgraph Client["Desktop (Tauri v2) & Web SPA"]
        UI["React + Vite UI (apps/app, apps/web)<br/>Board · Backlog · Sprints · Issues · Handbook · ⌘J Assistant"]
        Core["packages/core + packages/domain<br/>Workspace reducer · 56-tool executor · Undo/Redo · Mermaid SVG parser"]
        Spot["macOS CoreSpotlight Bridge<br/>(objc2 / objc2-foundation / block2)"]
    end

    subgraph Storage["Local Persistence (Single File)"]
        Store["crates/hermione-store (Rust)<br/>Atomic JSON store + daily backups"]
        Sync["crates/hermione-sync (Automerge CRDT)<br/>+ crates/hermione-relay (Docker, scaffolded)"]
    end

    subgraph LocalAI["On-Device Inference (Apple Metal / CPU)"]
        Llama["llama.cpp (llama-server --jinja)<br/>OpenAI-compatible /v1/chat/completions"]
        GGUF["hermione-2b-v2-Q4_K_M.gguf (1.32 GB)<br/>hermione-2b-web-v2-Q4_K_M.gguf (1.32 GB)"]
    end

    subgraph Distribution["Signed Model Distribution"]
        GH["GitHub Release<br/>Ed25519-signed models.json"]
        HF["Hugging Face Hub<br/>ansarbuilds/hermione-models"]
    end

    UI --> Core
    Core --> Store
    Core -.-> Sync
    UI --> Spot
    Core --> Llama
    Llama --> GGUF
    GH -->|"Verifies Ed25519 + SHA-256"| LocalAI
    HF -->|"HTTPS download once"| GGUF
```

### Key Monorepo Components

| Path | Language / Stack | Responsibility |
| --- | --- | --- |
| `apps/app` | Vite, React, TypeScript | Single-page desktop/web UI with IndexedDB fallback in browser mode |
| `apps/web` | Next.js, React, TypeScript | Shared UI components, visual Markdown editor, custom SVG Mermaid renderer, Playwright E2E |
| `apps/desktop/src-tauri` | Rust, Tauri v2, `objc2` | Native macOS/Windows window, global quick-capture (`⇧⌘Space`), native notifications, CoreSpotlight indexing |
| `packages/domain` | TypeScript | Immutable workspace domain types, permissions, fixtures, custom Mermaid flowchart/sequence parser |
| `packages/core` | TypeScript | Workspace state transitions, 56-tool assistant schema & executor, Tauri bindings, Spotlight sync |
| `crates/hermione-store` | Rust | Local atomic file persistence + daily rolling backups |
| `crates/hermione-sync` / `hermione-relay` | Rust, Automerge | CRDT document model and self-hostable sync relay (scaffolded for next phase) |
| `scripts/license.mjs` | Node.js `node:crypto` | Ed25519 keygen, Pro license key signing/verification, and `models.json` manifest signing |
| `ml/` | Python, Bash, Unsloth, TRL, `llama.cpp` | Synthetic dataset generator, QLoRA fine-tuning, GGUF quantization, deterministic eval, Runpod automation |

### Cryptographic Model Manifest & Security Boundary
- **Signed model downloads:** `scripts/license.mjs sign-manifest` signs `models.src.json` with an offline Ed25519 private key (`~/.hermione-license/private.pem` — never copied to any cloud pod or CI runner) and publishes `models.json` to GitHub Releases.
- **Verification on client:** Hermione verifies the Ed25519 signature of `models.json` against the embedded public key, downloads the `.gguf` binary from Hugging Face over HTTPS, and checks its exact SHA-256 digest before loading it into `llama.cpp`.
- **Offline privacy guarantee:** In `hermione-2b` (`ai` mode), zero network calls occur during inference. In `hermione-2b-web` (`ai-web` mode), only sanitized search queries leave the machine; workspace context remains local.

---

## 2. Assistant Tool Surface (`ml/tools.json`)

The initial `v1` models were trained on **19 workspace tools** (`hermione-2b`) plus **2 web research tools** (`hermione-2b-web`). On November 30, 2026, both models were retrained (`v2`) on **all 54 workspace tools** (plus the 2 web research tools), exported directly from `packages/core/src/assistant/tools.ts` via `pnpm ai:schema`.

> **v2 Retraining (November 30, 2026):** `hermione-2b-v2` scores **95.8% exact / 100% right tools** across all 54 workspace tools (base: 42.5%), and `hermione-2b-web-v2` scores **96.7% exact / 99.2% right tools** across all 56 tools (base: 52.1%), with multi-step read-tool lookup before answering. See [ai-assistant.md → Retraining after the November 2026 overhaul](ai-assistant.md#retraining-after-the-november-2026-overhaul), the [assistant audit](audit/2026-11-28-assistant-audit.md), and [decision 005](decisions/005-assistant.md). The table below shows the original 19-tool foundation; the additional 35 tools cover pages, releases, goals, labels, WIP limits, saved views, recurring tasks, log work, watch, vote, rank, clone, triage, and sprint edits.

### Workspace Tools (19)

| Category | Tool | Parameters |
| --- | --- | --- |
| **Navigation & UI** | `navigate` | `view`, `issue` |
| | `set_theme` | `theme` |
| | `set_accent` | `accent` |
| | `set_density` | `density` |
| | `set_text_size` | `size` |
| | `toggle_sidebar` | *(none)* |
| **Query & Summary** | `search_issues` | `text`, `status`, `assignee`, `priority`, `type`, `overdue` |
| | `summarize` | `scope` |
| | `catch_up` | `key`, `days` |
| **Issue Lifecycle** | `create_issue` | `summary`, `type`, `priority`, `assignee`, `points`, `due`, `labels`, `sprint`, `parent`, `status`, `description` |
| | `update_issues` | `keys`, `status`, `priority`, `assignee`, `points`, `due`, `type`, `sprint`, `add_labels`, `remove_labels`, `summary` |
| | `comment` | `key`, `text` |
| | `archive_issues` | `keys` |
| **Sprint Management** | `create_sprint` | `name`, `goal`, `weeks` |
| | `plan_sprint` | `sprint`, `keys`, `points` |
| | `start_sprint` | `sprint` |
| | `complete_sprint` | `unfinished` |
| **Handbook / Pages** | `create_page` | `title`, `body`, `parent` |
| | `draft` | `kind`, `sprint`, `release` |

### Web Research Tools (+2 in `hermione-2b-web`)

| Tool | Parameters | Constraint |
| --- | --- | --- |
| `web_search` | `query` | External facts only; never leak private workspace details into query |
| `read_web_page` | `url` | Fetch page content returned by `web_search`; final answer must cite source hostname |

---

## 3. Synthetic Dataset & Training Pipeline

### Dataset Generation (`ml/generate_dataset.py`)
- Pure Python stdlib generator producing **30,000 examples per variant** (`data-ai` and `data-ai-web`), split deterministically into **28,800 train / 600 val / 600 test**.
- Covers 26–28 behavioral generators: issue creation, status moves, assignment, search, sprint planning/moves, multi-turn follow-ups (`"and give it to Lucas"`), mid-thread corrections (`"wrong person, it's Omar"`), compound multi-tool requests, vague/ambiguous requests requiring clarification, pure chat (no tool call), and multi-step web research with hostname citation.
- Average rendered sequence length (system prompt + 19–21 JSON tool schemas + workspace snapshot + conversation): **~2,800 tokens**.

### QLoRA Fine-Tuning (`ml/train.py`)
- **Framework:** Unsloth `2026.11.12` + TRL `SFTTrainer` + `transformers 5.17.0` + PyTorch `2.14.1+cu130` (`bf16=True`).
- **Adapter config:** 4-bit QLoRA (`load_in_4bit=True`), `r=32`, `lora_alpha=32`, `lora_dropout=0`, targeting all 7 attention/MLP projections (`q_proj`, `k_proj`, `v_proj`, `o_proj`, `gate_proj`, `up_proj`, `down_proj`), Unsloth gradient checkpointing.
  - On `unsloth/Qwen3.5-2B`: **21,823,488 trainable parameters** out of 2,235,065,152 (**0.98%**).
- **Optimization:** `lr=2e-4`, cosine scheduler, `warmup_ratio=0.03`, `adamw_8bit`, `per_device_train_batch_size=8`, `gradient_accumulation_steps=2` (effective batch size **16**, **1,800 optimizer steps** for `EPOCHS=1`), `max_length=4096`.
- **Loss masking:** `train_on_responses_only(instruction_part="<|im_start|>user\n", response_part="<|im_start|>assistant\n", num_proc=1)` so gradients flow exclusively through assistant responses and tool calls, never through the 2,700-token system/tool prompt.
- **Export (`ml/export_gguf.sh`):** Merges LoRA into 16-bit weights (`save_pretrained_merged`), converts to FP16 GGUF via `llama.cpp/convert_hf_to_gguf.py`, and quantizes to **`Q4_K_M`** via CUDA-built `llama-quantize`.

### Deterministic Evaluation (`ml/eval.py`)
- Serves the quantized `.gguf` on CUDA `llama-server --jinja -c 8192 -ngl 99` and queries `/v1/chat/completions` with `temperature=0`, `tool_choice="auto"` across **500 held-out test requests**.
- **Exact match:** Normalized tool call list `(name, canonical_sorted_json_args)` must match ground truth identically (issue keys uppercased, list args sorted, free-text comment bodies ignored, web answers must cite the `read_web_page` hostname).
- **Right tools:** Exact match on the sequence of tool names regardless of arguments.
- **Release gate:** `MIN_EXACT=0.85`. Any model below 85% exits non-zero and is never uploaded or added to `models.src.json`.

---

## 4. Production Training Runs, Hardware, and Results

### Hardware & Throughput Comparison (Runpod Secure Cloud)

| Pod | GPU | Specs | Rate | Model Trained | Step Time | Wall Time (1,800 steps) |
| --- | --- | --- | --- | --- | --- | --- |
| `lql7yolclc175a` | NVIDIA A40 | 48 GB VRAM, 9 vCPU, 50 GB RAM | \$0.59/hr | `hermione-2b` (`Qwen3.5-2B`) | ~7.0 s/it | ~3h 39m |
| `nqzlv89xxz4h63` | NVIDIA L40S | 48 GB VRAM, 16 vCPU, 188 GB RAM | \$1.09/hr | `hermione-2b-web` (`Qwen3.5-2B`) | ~4.8 s/it | ~2h 31m |
| `cu5pp9ixjvhf63` | NVIDIA H100 SXM | 80 GB HBM3, 26 vCPU, 251 GB RAM | \$4.39/hr | `hermione-4b` (`Qwen3-4B-Instruct-2507`) | ~2.6 s/it | ~1h 23m |

*(Note: `Qwen3.5-2B` ran without the optional `causal-conv1d` CUDA extension and fell back to reference PyTorch linear-attention conv1d, accounting for its higher per-step time relative to standard attention on `Qwen3-4B`.)*

### Evaluation Results (500 Held-Out Requests Each)

| Model | Base Exact / Tools | Trained Exact / Tools | Delta | 100%-Accuracy Categories | Lowest Categories | Published |
| --- | --- | --- | --- | --- | --- | --- |
| **`hermione-2b`** | 47.2% / 84.4% | **92.6% / 97.2%** | **+45.4% / +12.8%** | 14 categories (`navigate`, `correction`, `summarize`, `move`, `page`, `priority`, `points`, `assign`, `draft`, `comment`, `accent`, `archive`, `theme`, `density`) | `due` (60%), `vague` (81%), `compound` (84%), `sprint` (86%), `create` (87%) | **Yes** |
| **`hermione-2b-web`** | 45.0% / 85.4% | **91.2% / 96.2%** | **+46.2% / +10.8%** | 12 categories (`page`, `summarize`, `move`, `assign`, `correction`, `theme`, `comment`, `accent`, `catch_up`, `chat`, `archive`, `density`) | `draft` (64%), `vague` (65%), `due` (71%), `text` (73%), `create` (82%) | **Yes** |
| **`hermione-4b`** | 46.4% / 82.4% | **74.8% / 76.8%** | +28.4% / -5.6% | 6 categories (`sprint`, `summarize`, `sprint_move`, `chat`, `catch_up`, `clarify`) | `correction` (12%), `navigate` (17%), `comment` (31%), `density` (50%), `follow_up` (57%) | **No (< 85%)** |

### Published Artifacts (Current Signed Manifest)

| Model ID | File | Size | SHA-256 | Exact / Tools (v2, 240 held-out) | Hugging Face URL |
| --- | --- | --- | --- | --- | --- |
| `hermione-2b` | `hermione-2b-v2-Q4_K_M.gguf` | 1,322,976,000 B | `136b7e48470cf1c17af7243e79f13471845c32ca8b7002c8d664da6ed5f6c393` | **95.8% / 100.0%** | `https://huggingface.co/ansarbuilds/hermione-models/resolve/main/hermione-2b-v2-Q4_K_M.gguf` |
| `hermione-2b-web` | `hermione-2b-web-v2-Q4_K_M.gguf` | 1,322,976,000 B | `1bb86fea66a70c6c9a0fb4bd9b2896a128bc324c82c5a7e52929762f0185ed6d` | **96.7% / 99.2%** | `https://huggingface.co/ansarbuilds/hermione-models/resolve/main/hermione-2b-web-v2-Q4_K_M.gguf` |

### Root-Cause Analysis of `hermione-4b` (74.8%)
Inspecting `ml/out/runs/hermione-4b/run-tail.log` and `trained.json` shows `hermione-4b` frequently emitted literal closing tags with no parsed tool calls (`got [] </tool_call>\n\n</tool_call>`). Unlike `Qwen3.5-2B` (which renders XML-style `<function=...>` tool blocks cleanly under `llama-server --jinja`), `Qwen3-4B-Instruct-2507`'s Jinja template and `train_on_responses_only` boundary interacted with `<tool_call>` formatting during GGUF inference. Because both 2B models hit 91–93% on the exact same dataset, this is isolated to the 4B chat template / EOS alignment and does not affect the shipped 2B models.

---

## 5. Production Bugs Discovered & Fixed on Live Pods

All 6 fixes are committed on `main` (`88483bd`..`ed2fb97`):

1. **`88483bd` — Pre-loop `llama.cpp` setup, Linux SHA-256, HF Hub API, vLLM conflict removal:**
   - Added `--setup-only` to `ml/export_gguf.sh` and invoked it before the training loop in `ml/runpod.sh` so `llama-server` exists before the first base-model eval; guarded `--compare "$run/base.json"` when missing.
   - Replaced macOS-only `shasum -a 256` with `sha256sum` fallback, switched base downloads to atomic `.tmp` + `mv`, replaced deprecated `huggingface-cli upload` with `huggingface_hub.HfApi().upload_file(...)`, and removed unused `vllm` from `ml/requirements.txt`.
2. **`2336456` — Ubuntu 24.04 PEP 668 & zipfile permissions:**
   - Exported `PIP_BREAK_SYSTEM_PACKAGES=1` in `ml/runpod.sh` and `ml/export_gguf.sh` and invoked `bash "$ML/export_gguf.sh"` since `python3 -m zipfile -e` strips executable bits.
3. **`9473d93` — Preserving CUDA PyTorch & enabling CUDA `llama.cpp` build:**
   - `llama.cpp/requirements/requirements-convert_hf_to_gguf.txt` pulled `torch==2.11.0+cpu` and downgraded `transformers==4.57.6`. Fixed `export_gguf.sh` to install only `gguf sentencepiece protobuf` when `torch` is already present, and prepended `/usr/local/cuda/bin` to `PATH` with `-DGGML_CUDA=ON -DCMAKE_CUDA_ARCHITECTURES=native`.
4. **`5858d09` — Unwrapping `Qwen3VLProcessor` & TRL `max_length`:**
   - `FastLanguageModel.from_pretrained("unsloth/Qwen3.5-2B")` returns a `Qwen3VLProcessor`; unwrapped `getattr(tokenizer, "tokenizer", tokenizer)` for `SFTTrainer` and updated `SFTConfig` to `max_length=args.max_len`.
5. **`3a61134` — Eliminating PyArrow nested-schema `null`-key bloat:**
   - `Dataset.from_list(rows)` unioned heterogeneous tool parameter dicts into a single Arrow schema, padding every tool with `null` keys and pushing ~2,800-token prompts past 4,096 tokens (truncating `<|im_start|>assistant\n`). Fixed by rendering `apply_chat_template(...)` in Python before constructing the `Dataset`.
6. **`ed2fb97` — Fixing post-CUDA `datasets.map` fork deadlock:**
   - On 26-vCPU H100, `datasets.map(num_proc=8)` forked after CUDA initialization and deadlocked at 100% map completion. Fixed with `dataset_num_proc=1` in `SFTConfig` and `num_proc=1` in `train_on_responses_only`.

---

## 6. Usage, Self-Hosting, and Retraining

### Direct Install (End Users)
- **macOS (Apple Silicon):** Download `Hermione_0.4.2_aarch64.dmg` from [GitHub Releases](https://github.com/ansarbuilds/Hermione/releases), drag to Applications, right-click → **Open**, then download `Hermione AI 2B` or `Hermione AI + Web 2B` in **Settings → Assistant**.

### Run from Source (Developers)
```bash
git clone https://github.com/ansarbuilds/Hermione.git
cd Hermione
pnpm install
pnpm desktop     # Native Tauri desktop window (or `pnpm dev` for browser at http://localhost:5173)
```

### Agentic Setup (Claude Code / Codex / Gemini / Cursor)
Give any coding agent this prompt:
```text
Clone https://github.com/ansarbuilds/Hermione.git, run `pnpm install`, verify with `pnpm test && pnpm typecheck`, and launch the desktop app with `pnpm desktop` (or web mode with `pnpm dev`).
```

### Retrain on Runpod
Follow [ml/POD.md](../ml/POD.md) or run directly on any CUDA 12.8+ pod:
```bash
export HF_REPO=yourname/hermione-models HF_TOKEN=hf_...
EPOCHS=1 nohup bash ml/runpod.sh > ml/out/run.log 2>&1 &
```
Sign and publish on your Mac (private key never leaves your Mac):
```bash
node scripts/license.mjs sign-manifest ml/out/models.src.json ml/out/models.json
gh release upload "$(gh release view --json tagName -q .tagName)" ml/out/models.json --clobber
```

---

## 7. Next Steps

0. **Corpus-level regression gate:** Score the v2 54-tool models directly against all rows in `assistant-corpus.test.ts` ([notes](ai-assistant.md#retraining-after-the-november-2026-overhaul)).
1. **Data flywheel (30-day dogfooding):** Log real missed intents from daily usage, expand `g_due`, `g_vague`, and `g_draft` generators in `ml/generate_dataset.py`, and re-evaluate.
2. **4B model fix:** Audit `Qwen3-4B-Instruct-2507`'s Jinja chat template vs `llama-server --jinja` stop tokens so `hermione-4b` and `hermione-4b-web` clear the 85% gate.
3. **Optional `causal-conv1d` wheel:** Install prebuilt `causal-conv1d` on Runpod to cut `Qwen3.5-2B` training time by ~2×.
4. **CRDT sync & mobile:** Activate `crates/hermione-sync` (Automerge) + `crates/hermione-relay` for multi-device desktop/iOS sync.

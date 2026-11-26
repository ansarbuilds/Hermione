# Hermione's own AI

The goal: type what you want, the way you'd tell a teammate, and Hermione does
it. "Plan next sprint around the checkout bugs, give the API ones to Priya, and
switch me to dark mode." It works only inside the app, never on the web, and it
runs on your own machine with a model you trained.

## What exists today

Press **⌘J** (or the sparkle button) anywhere in a project.

| Part | Where | What it does |
| --- | --- | --- |
| Tool catalog | `apps/web/lib/assistant/tools.ts` | 17 actions the assistant may take, as JSON-schema tools: issues, comments, sprints, pages, archive, search, summaries, navigation, theme, colour, density, text size, sidebar |
| Built-in engine | `apps/web/lib/assistant/engine.ts` | Understands everyday requests offline with no model: dates, people, priorities, points, labels, several requests in one sentence. Answers instantly |
| Executor | `apps/web/lib/assistant/execute.ts` | Runs tool calls with the same permission checks and history as clicking. Every answer has Undo; completing a sprint and archiving ask first |
| Model slot | `apps/web/lib/assistant/model.ts` | Anything the engine can't place goes to **your model** through any OpenAI-compatible server on this machine (llama.cpp, Ollama, LM Studio, vLLM). Set it in **Settings → Assistant** |
| Training kit | `ml/` | Generates training data from the tool catalog, fine-tunes on RunPod, evaluates, exports a GGUF the app can run |

The built-in engine keeps working whether or not a model is connected, so the
assistant is never worse than today while you experiment.

## Why fine-tune a small model, not train one from scratch

Teaching a model English from nothing costs millions of dollars of compute.
Hermione doesn't need that: it needs a model that already reads English well to
become very good at one narrow job, which is turning requests into these 17
tool calls with the right issue keys, names and dates. That is a fine-tune: a
few hours on one rented GPU, for a few dollars a run.

**Recommended base: Qwen2.5 Instruct (1.5B, 3B, 7B).** Apache-2.0 for the 1.5B
and 7B (check the 3B licence, which is more restrictive, before shipping it),
strong at tool calling for its size, supported by Unsloth, llama.cpp and
Ollama. Llama 3.2 3B and Phi-4-mini are reasonable alternatives to compare.

| Size | Runs on | Download (Q4) | Expect |
| --- | --- | --- | --- |
| 1.5B | Any Apple Silicon Mac, 8 GB | ~1 GB | Fast; great at single commands, weaker on long compound ones |
| 3B | 16 GB Mac | ~2 GB | The sweet spot for a desktop app |
| 7B | 16–32 GB Mac | ~4.5 GB | Best understanding; slower on older machines |

## The plan

### Phase 1 — Baseline (free, an evening)

1. `pnpm ai:schema` writes the tool catalog to `ml/tools.json`.
2. `python3 ml/generate_dataset.py --count 30000` writes train/val/test sets
   (no GPU, no network, about ten seconds).
3. Run an *untrained* Qwen2.5-3B locally with Ollama (`ollama run qwen2.5:3b`),
   point Hermione at `http://127.0.0.1:11434`, and run
   `python3 ml/eval.py --base-url http://127.0.0.1:11434 --model qwen2.5:3b`.
   That number is what training has to beat.

### Phase 2 — First fine-tune (RunPod, about $1–5)

Rent one **RTX 4090** (24 GB) and run the 1.5B and 3B QLoRA fine-tunes (below).
Each takes roughly 30–90 minutes on 30k examples. Export to GGUF, download,
serve with llama.cpp, connect in Settings, run `eval.py`. Target: **95%+ exact
match** on the test set and the right tool on 99%.

### Phase 3 — Make it really good (about $20–80)

- **Harder data.** Add generators for what real use shows it gets wrong:
  vague references ("the Safari one"), relative dates, plural pronouns,
  corrections ("no, the other one"), follow-ups in a conversation.
- **Your own requests.** Turn on a local log of requests whose result you kept
  (not undone). Those become training examples. Nothing leaves your machine.
- **Bigger model.** Try the 7B on an **L40S** or **A100 80GB**. Compare it with the
  3B on the same test set and on speed on your Mac, then pick one.
- **Sweep.** 5–10 runs varying learning rate, LoRA rank and epochs.

### Phase 4 — Ship it inside the desktop app

- Bundle `llama-server` (llama.cpp, MIT) as a sidecar like the bundled Node,
  started on a free local port when the assistant is enabled.
- Download the GGUF on first use from your GitHub release (about 1–2 GB) instead of
  growing the installer; check its SHA-256.
- Default **Settings → Assistant** to the bundled model; keep the built-in
  engine as the instant first pass.

### Phase 5 — Think bigger

- **Writing.** "Draft a retro from this sprint" or "write release notes for v1.2"
  produce pages from the sprint report and issue history (generation, not just tool calls).
- **Planning agent.** Multi-step plans the assistant shows before running:
  "Split HER-1 into stories, estimate them, and spread them over two sprints."
- **Semantic search.** A small embedding model (e.g. bge-small, 33M parameters)
  so ⌘K and the assistant find "the Safari login bug" without exact words.
- **Voice.** whisper.cpp for "hold ⌥ and talk", fully on-device.
- **Preference learning.** Use kept-vs-undone results for a DPO pass so it
  learns your habits.

## Running a fine-tune on RunPod

1. **Create a pod.** Template *RunPod PyTorch 2.x* (CUDA 12), GPU **RTX 4090** for
   1.5B/3B or **L40S / A100 80GB** for 7B. Add a 50 GB network volume so models and
   datasets survive restarts. Community Cloud is cheapest; Secure Cloud is
   steadier.
2. **Get the code onto it.** In the pod's terminal:
   ```bash
   git clone https://github.com/ansarbuilds/Hermione && cd Hermione/ml
   pip install -r requirements.txt
   python3 generate_dataset.py --count 30000
   ```
   (The repository is private: use a GitHub token, or `scp` the `ml/` folder.)
3. **Train.**
   ```bash
   python3 train.py --model unsloth/Qwen2.5-1.5B-Instruct --out runs/q15 --epochs 2   # pilot
   python3 train.py --model unsloth/Qwen2.5-3B-Instruct --out runs/q3 --epochs 2
   ```
4. **Export and check on the pod.**
   ```bash
   ./export_gguf.sh runs/q3/merged hermione-3b
   llama.cpp/build/bin/llama-server -m hermione-3b-Q4_K_M.gguf --jinja --port 8080 &
   python3 eval.py --base-url http://127.0.0.1:8080 --model hermione
   ```
5. **Bring it home.** Download `hermione-3b-Q4_K_M.gguf`, then on your Mac:
   ```bash
   brew install llama.cpp
   llama-server -m hermione-3b-Q4_K_M.gguf --jinja --port 8080
   ```
   In Hermione: **Settings → Assistant → Your model**, address
   `http://127.0.0.1:8080`, **Test connection**, **Save**.
6. **Stop the pod** when you're done; a stopped pod with a volume costs only storage.

## Budget

RunPod prices per GPU-hour, November 2026, from third-party price trackers
([Thunder Compute](https://www.thundercompute.com/blog/runpod-pricing-vs-thunder-compute),
[gpueconomy](https://gpueconomy.com/providers/runpod),
[computeprices](https://computeprices.com/providers/runpod)). Check
[RunPod's pricing page](https://www.runpod.io/pricing) before you start; Community
Cloud stock varies.

| GPU | Community | Secure | Good for |
| --- | --- | --- | --- |
| RTX 4090 24 GB | ~$0.34 | ~$0.89 | 1.5B–3B QLoRA, GGUF export |
| L40S 48 GB | ~$0.79 | ~$1.09 | 3B–7B LoRA, faster runs |
| A100 80 GB | ~$1.19–1.39 | ~$1.79–2.19 | 7B LoRA, big batches |
| H100 80 GB | ~$1.99–2.69 | ~$3.99–4.39 | Full fine-tunes, many sweeps |

| Stage | What | Estimate |
| --- | --- | --- |
| Phase 1 | Data and baseline on your Mac | $0 |
| Phase 2 | ~6 h on an RTX 4090: pilot 1.5B, 3B, export, eval | **$2–6** |
| Phase 3 | ~40 h mixed 4090 / L40S for sweeps; a few 7B runs on A100 | **$25–80** |
| Storage | 50 GB network volume for a few months | a few dollars a month |
| Optional | 7B full fine-tune on 4× H100, 10 h | ~$110 a run |

**Suggested exploration budget: $100–200** covers everything through Phase 3
with plenty of failed experiments. Going past ~$500 only makes sense for full
fine-tunes of 7B+ models or training a model to write long documents.

## Privacy and safety

- The model runs on your machine; the app never sends workspace data anywhere.
- Every action goes through the same permission checks as the interface, is
  recorded in issue history, and can be undone with one click or ⌘Z.
- Completing a sprint and archiving issues always ask first.
- The training data is synthetic; your real requests are used only if you
  opt in, and only on your machine.

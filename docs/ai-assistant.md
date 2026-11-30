# Hermione's own AI

The goal: type what you want, the way you'd tell a teammate, and Hermione does
it. "Plan next sprint around the checkout bugs, give the API ones to Priya, and
switch me to dark mode." It works only inside the app, never on the web, and it
runs on your own machine with a model you trained.

## What exists today

Press **⌘J** (or the sparkle button) anywhere in a project.

| Part | Where | What it does |
| --- | --- | --- |
| Tool catalog | `packages/core/src/assistant/tools.ts` | 54 actions the assistant may take, as JSON-schema tools. Issues (every field, clone, rank, links, comments, log work, watch, vote, triage, archive, delete, restore), sprints, releases, goals, pages (create, read, edit, move, archive, privacy, page into issues), drafts (retro, release notes, status update, spec), project (rename, labels, WIP limits, saved views, recurring, clear), search, summaries, navigation to every view, page and Settings section, and appearance. Full list: [guide/assistant.md](guide/assistant.md#every-tool) |
| Built-in engine | `packages/core/src/assistant/engine.ts` | Understands everyday requests offline with no model. It reads clause by clause and handles dates, people, priorities, points and labels, bulk filter queries, typos, "it" after a create, and follow-ups ("same for", "oops, I meant…"). If it understands only part of a request, it runs that part and names the rest. Answers instantly. Design: [decisions/005](decisions/005-assistant.md) |
| Replies when nothing ran | `packages/core/src/assistant/fallback.ts` | Small talk, a capabilities list, pointers to Settings for things that live there (statuses, people, automations, emptying the Trash), and "I left out X" for partial misses |
| Executor | `packages/core/src/assistant/execute.ts` | Runs tool calls with the same permission checks and history as clicking. `resolveCalls` turns filter queries into exact keys first. Deleting, archiving, clearing and completing a sprint ask first. Fields it sets get a sparkle on the issue page, with the request as the tooltip |
| Undo | `packages/core/src/library.ts` | Each answer is folded into one named undo entry (`undoMarker`, `foldUndoSince`). Undo under an answer reverts it only while nothing newer was saved (`undoIfNewest`) |
| Plans and limits | `packages/core/src/assistant/plan.ts` | A model's answer with two or more changes, any answer with more than five, or a bulk query touching more than one issue, is shown as a plan first: tick or untick steps, then Apply. More than 25 changes in one request are refused |
| Regression corpus | `packages/core/src/assistant-corpus.test.ts` | 236 real requests with the expected tool and arguments, plus safety properties, and a check that a local model is shown the tool each one needs. Every gap found in use becomes a row here |
| Action log | Settings → Assistant | The last 200 requests the assistant acted on, kept on this Mac apart from the projects (they don't sync). Turn on *Keep examples* to also keep what the model saw, then *Export training data* gives JSONL for `ml/train.py`; undone answers and failed steps are left out |
| Model slot | `packages/core/src/assistant/model.ts` | Anything the engine can't place goes to Hermione AI or **your model** through any OpenAI-compatible server on this machine (llama.cpp, Ollama, LM Studio, vLLM). The model can call read tools and see their results, up to 4 rounds, before it answers. It is shown only the tools the conversation's words point to (`toolsFor`: 7 core tools plus 9 keyword groups), about half the prompt of the whole catalog, and the training kit applies the same rule. Set it in **Settings → Assistant** |
| Training kit | `ml/` | Generates training data from the tool catalog, fine-tunes on RunPod, evaluates, exports a GGUF the app can run |

The built-in engine keeps working whether or not a model is connected, so the
assistant is never worse than today while you experiment.

## Why fine-tune a small model, not train one from scratch

Teaching a model English from nothing costs millions of dollars of compute.
Hermione doesn't need that: it needs a model that already reads English well to
become very good at one narrow job, which is turning requests into these
tool calls with the right issue keys, names and dates. That is a fine-tune: a
few hours on one rented GPU, for a few dollars a run.

**Recommended bases (all Apache-2.0, so the result can be sold):** Qwen3.5 2B
for "Hermione AI" and Qwen3 4B Instruct 2507 for a stronger version; Gemma 4
E2B/E4B is worth comparing. Don't sell a model built on Qwen2.5-3B: its licence
is research-only. (Research notes, November 2026:
[docs/research](research/2026-11-roadmap-research.md).)

| Model | Runs on | Download (Q4) | Expect |
| --- | --- | --- | --- |
| Qwen3.5 2B | Any Apple Silicon Mac, 8 GB; recent iPhones | ~1.3 GB | Fast; great at single commands, weaker on long compound ones |
| Qwen3 4B Instruct 2507 | 16 GB Mac | ~2.5 GB | The sweet spot for a desktop app |
| 7–8B class | 16–32 GB Mac | ~4.5 GB | Best understanding; slower on older machines |

**Two Pro models.** *Hermione AI* is trained on the app's tools only.
*Hermione AI + Web* is trained with `generate_dataset.py --web`, which adds
`web_search` and `read_web_page`: the app runs the search (SearXNG or Brave) and
reads pages, and the model answers on your Mac. Only the search words leave it.

**Train where you like.** RunPod (below) or your own Mac:
[training-on-a-mac.md](training-on-a-mac.md).

## The plan

### Phase 1 — Baseline (free, an evening)

1. `pnpm ai:schema` writes the tool catalog to `ml/tools.json`.
2. `python3 ml/generate_dataset.py --count 30000` writes train/val/test sets
   (no GPU, no network, about ten seconds).
3. Run an *untrained* base model locally (`llama-server -hf unsloth/Qwen3.5-2B-GGUF:Q4_K_M --jinja --port 8080`,
   or Ollama), point Hermione at it, and run
   `python3 ml/eval.py --base-url http://127.0.0.1:8080 --model qwen`.
   That number is what training has to beat.

### Phase 2 — First fine-tune (RunPod, about $1–5)

Rent one **RTX 4090** (24 GB) and run the 2B and 4B fine-tunes (below), or train the 2B on your Mac.
Each takes roughly 30–90 minutes on 30k examples. Export to GGUF, download,
serve with llama.cpp, connect in Settings, run `eval.py`. Target: **95%+ exact
match** on the test set and the right tool on 99%.

### Phase 3 — Make it really good (about $20–80)

- **Harder data.** Add generators for what real use shows it gets wrong:
  vague references ("the Safari one"), relative dates, plural pronouns,
  corrections ("no, the other one"), follow-ups in a conversation.
- **Your own requests.** Turn on a local log of requests whose result you kept
  (not undone). Those become training examples. Nothing leaves your machine.
- **Bigger model.** Try a 7–8B on an **L40S** or **A100 80GB**. Compare it with the
  4B on the same test set and on speed on your Mac, then pick one.
- **Sweep.** 5–10 runs varying learning rate, LoRA rank and epochs.

### Phase 4 — Ship it inside the desktop app (started)

Done: **Settings → Assistant → Hermione AI** (Pro) downloads the model into the
data folder with a progress bar, checks its SHA-256 when one is set, starts
`llama-server` on a free local port when needed, and stops it with the app
(`apps/web/lib/models.ts`). Until the trained model is published it offers the
Qwen3.5 2B base as a preview. Build the app with
`HERMIONE_MODEL_URL=<release asset> HERMIONE_MODEL_SHA256=<hash>` to ship yours.

Done in 0.3.0: `llama-server` ships inside the app (llama.cpp `b12823`, pinned in
`apps/desktop/scripts/llama.json`), so nobody needs Terminal. Homebrew's
`llama-server` or `HERMIONE_LLAMA_SERVER` are still used if the bundled one is missing.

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

## Next training run (after the November 2026 overhaul)

The published Hermione AI 2B was trained on the first 19 workspace tools (plus
2 web tools). The app now has 54 tools, and the model gets read results back
before it answers. Until the model is retrained, the built-in engine covers the
new tools for common phrasings. Free-form requests that reach the model can only
use the tools it knows.

What the next run should teach, in order of value:

1. **The 35 tools it hasn't seen.** Generators exist in
   `ml/generate_dataset.py`: `g_remove_part`, `g_fields`, `g_issue_actions`,
   `g_sprint_edit`, `g_release_goal`, `g_pages_more`, `g_nav_more`. Run
   `pnpm ai:schema` first so `ml/tools.json` matches the app.
2. **Look, then answer.** Rows where the model calls `search_issues`,
   `issue_details`, `read_page` or `summarize`, gets a `tool` message with the
   result, and then answers in words or makes the change. Example: "which of my
   issues is most urgent?" or "summarise the open bugs". These rows don't exist
   yet. They need the tool-result turn format the web research rows already use
   (`WEB_STEP`), applied to read tools.
3. **Safety habits.** Removing part of an issue is an update, never a delete.
   Settings-only requests get a pointer, not an issue (`g_settings_only`). A
   change to "all X" is one call with a `query`, not a list of keys (`g_bulk`).
   Wiping the project is `clear_project`.
4. **Follow-ups across turns.** "Same for AB-6", "AB-7 too", "no, AB-6",
   "oops, I meant in progress", with the previous answer in the history
   (`g_follow_up` and `g_correction`, to be extended to the new tools).
5. **The open page.** The context now says `The open page is “<title>”.` Add rows for
   "summarise this", "turn this into tasks" and "add a section about…" with a
   page open.
6. **Evaluation.** Besides `ml/eval.py` on the generated test set, score the
   model on the 236 rows of `assistant-corpus.test.ts`, exported as eval
   cases. Ship only if it beats the current 92.6% exact match on the old test
   set and passes every safety row.

Budget: the same shape as the last run (2B and 2B + Web on one RTX 4090, about
2–3 hours with export and eval) is **about $5–15**, or $0 on a Mac. A 4B attempt
adds about the same again.

## Running a fine-tune on RunPod

**Step-by-step guide, including budget, rules and fixes: [`ml/POD.md`](../ml/POD.md).**

**The short way:** on the pod, `git clone` the repository and run
`ml/runpod.sh`. It trains Hermione AI and Hermione AI + Web at 2B and 4B,
scores each against the untrained base and a pass mark (85% exact by
default), and writes `ml/out/models.src.json`; set `HF_REPO` and `HF_TOKEN`
to upload the files too. Try `QUICK=1 ml/runpod.sh` first (a few minutes) to
check the pod works. Then sign the list on your Mac with
`node scripts/license.mjs sign-manifest ml/out/models.src.json models.json`
and attach `models.json` to the latest release. The steps it runs, one by one:

1. **Create a pod.** Template *RunPod PyTorch 2.x* (CUDA 12), GPU **RTX 4090** for
   2B/4B or **L40S / A100 80GB** for 7B. Add a 50 GB network volume (or an 80 GB container disk) so models and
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
   python3 train.py --model unsloth/Qwen3.5-2B --out runs/q35-2b --epochs 2
   python3 train.py --model Qwen/Qwen3-4B-Instruct-2507 --out runs/q3-4b --epochs 2
   ```
4. **Export and check on the pod.**
   ```bash
   ./export_gguf.sh runs/q3-4b/merged hermione-4b
   llama.cpp/build/bin/llama-server -m hermione-4b-Q4_K_M.gguf --jinja --port 8080 &
   python3 eval.py --base-url http://127.0.0.1:8080 --model hermione
   ```
5. **Bring it home.** Download `hermione-4b-Q4_K_M.gguf`, then on your Mac:
   ```bash
   brew install llama.cpp
   llama-server -m hermione-4b-Q4_K_M.gguf --jinja --port 8080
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
| RTX 4090 24 GB | ~$0.34 | ~$0.89 | 2B–4B QLoRA, GGUF export |
| L40S 48 GB | ~$0.79 | ~$1.09 | 3B–7B LoRA, faster runs |
| A100 80 GB | ~$1.19–1.39 | ~$1.79–2.19 | 7B LoRA, big batches |
| H100 80 GB | ~$1.99–2.69 | ~$3.99–4.39 | Full fine-tunes, many sweeps |

| Stage | What | Estimate |
| --- | --- | --- |
| Phase 1 | Data and baseline on your Mac | $0 |
| Mac route | Train the 2B/4B on a MacBook Air instead of Phase 2 | $0 (time and electricity) |
| Phase 2 | ~6 h on an RTX 4090: 2B and 4B, export, eval | **$2–6** |
| Phase 3 | ~40 h mixed 4090 / L40S for sweeps; a few 7B runs on A100 | **$25–80** |
| Storage | 50 GB network volume for a few months | a few dollars a month |
| Optional | 7B full fine-tune on 4× H100, 10 h | ~$110 a run |

**Suggested exploration budget: $100–200** covers everything through Phase 3
with plenty of failed experiments. Going past ~$500 only makes sense for full
fine-tunes of 7B+ models or training a model to write long documents.

## Privacy and safety

- The model runs on your machine; the app never sends workspace data anywhere.
- With *AI + Web* on, only search words (to SearXNG or Brave) and requests for the
  pages it reads leave the Mac. Answers list the searches and sources. Pages on
  local or private network addresses are never fetched.
- Every action goes through the same permission checks as the interface, is
  recorded in issue history, and can be undone with one click or ⌘Z.
- Deleting, archiving, clearing the project and completing a sprint always ask
  first. Deleted things stay in the Trash for 30 days.
- Undo under an answer reverts exactly that answer, never a newer change.
- More than five changes, or more than one from a model, are shown as a plan to
  approve first; more than 25 in one request are refused.
- The training data is synthetic; your real requests are used only if you
  opt in (*Keep examples* in Settings → Assistant), and only on your machine:
  the export is a file you choose what to do with.

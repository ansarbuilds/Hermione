# Training Hermione's model on a Mac

You don't need to rent a GPU to train Hermione's assistant. A MacBook Air with
Apple Silicon can fine-tune a small model overnight with Apple's
[MLX-LM](https://github.com/ml-explore/mlx-lm). It's slower than RunPod, but it
costs nothing and your data never leaves the laptop.

**Rule of thumb:** use the Mac for small models and experiments, and RunPod for
big sweeps and the 4B+ models. See [ai-assistant.md](ai-assistant.md) for the
RunPod route and budget.

## What your Mac can train

"4-bit" means the base model is compressed so it fits in memory; only a small
adapter (the LoRA) is trained on top. This is called QLoRA.

| Your Mac's memory | Preset | Base model (Apache-2.0) | Model file after export | Expect |
| --- | --- | --- | --- | --- |
| 8 GB | `air8` | Qwen3.5 2B, 4-bit | ~1.3 GB | Works, but close the browser and other apps |
| 16 GB | `air16` | Qwen3 4B Instruct, 4-bit | ~2.5 GB | Comfortable; best choice for most Airs |
| 32 GB+ | `pro32` | Qwen3 4B Instruct, 16-bit | ~2.5 GB | Better quality, longer runs |
| any | `tiny` | Qwen3 1.7B, 4-bit | ~1 GB | A 10–20 minute smoke test |

**Why these models?** They're Apache-2.0, so a model trained from them can be
sold as part of Hermione Pro. The older Qwen2.5-3B is under a research-only
licence and can't be sold.

**How long?** Nobody has published reliable MacBook Air training benchmarks
yet, so treat these as guesses to check on your own machine: roughly 30–90
minutes per 1,000 steps for the 2B model, and a few hours for the 4B. The Air has
no fan, so long runs slow down when it gets hot. Plug it in, put it on a hard
surface, and let it run overnight.

## Step by step

### 1. Set up (once)

You need Python 3.10 or newer. macOS ships 3.9, so install a newer one first:

```bash
brew install python@3.12
```

Then, from the repository:

```bash
cd ml
python3.12 -m venv .venv
source .venv/bin/activate
pip install -r requirements-mac.txt
```

### 2. Make the training data

```bash
pnpm ai:schema                                  # from the repo root: copies the app's tools and instructions
python3 generate_dataset.py --count 8000        # ~10 seconds -> ml/data/
```

8,000 examples is plenty on a Mac. For the **Hermione AI + Web** model add
`--web`, which mixes in examples of when to search the web (and when not to):

```bash
python3 generate_dataset.py --count 8000 --web --out data-web
```

### 3. Smoke test (10–20 minutes)

```bash
python3 train_mlx.py --preset tiny --train-limit 500
```

If this finishes and prints "Merged model", everything works.

### 4. The real run

```bash
python3 train_mlx.py --preset air16             # or air8 on an 8 GB Mac
```

You'll see the training loss every 10 steps and the validation loss every 200.
Both should fall and then flatten. If validation loss starts *rising* while
training loss keeps falling, the model is memorising: stop and use the last
checkpoint.

- **Stopped or crashed?** Run the same command with `--resume`.
- **"Out of memory" or the Mac freezes?** Add `--layers 4`. Don't lower
  `--max-len`: every example carries the app's whole tool list (about 8,000
  tokens), and a shorter limit cuts off the answer the model is meant to learn.

**Why it fits in 16 GB, and why it isn't good enough yet.** `train_mlx.py`
runs training through `mlx_lora_tail.py`, which reads the long prompt without
gradients and trains only on the last 256 tokens, where the answer is. Stock
`mlx_lm.lora` needs well over 16 GB for 8,000-token examples on Qwen3.5. On an
M4 with 16 GB the 2B model takes about 18 seconds a step and peaks around
3.5 GB.

The catch is that the adapters also change how the prompt is read, and those
changes get no training signal. In the November 2026 run, validation loss fell
from 0.70 to 0.12 by step 400, then climbed past 1.0 with either learning rate.
The best checkpoint scored 22.5% exact (65% right tool) on 40 test requests,
against 85% to ship. Until the prompt is much shorter, train the release models
on a GPU with `ml/runpod.sh`, which sees whole examples.

MLX also stores Qwen3.5's norm and conv1d weights in its own layout, so
`./export_gguf.sh` on an MLX-merged model makes a GGUF that writes nonsense. Use
the MLX model with `mlx_lm.server` for trying it out.

### 5. Try it before exporting

```bash
mlx_lm.server --model runs/air16/merged --port 8080
```

In Hermione: **Settings → Assistant → Your model**, address
`http://127.0.0.1:8080`, **Test connection**, **Save**. Press ⌘J and ask
something the built-in engine can't do, like "the Safari one is actually urgent".

### 6. Score it

```bash
python3 eval.py --base-url http://127.0.0.1:8080 --model hermione --data data/test.jsonl
```

Compare with the untrained base model (run step 5 with the base model's name
instead of `runs/air16/merged`). Training should lift "right tool" close to 99%
and exact match into the 90s.

### 7. Export for the app

```bash
brew install llama.cpp                          # once
./export_gguf.sh runs/air16/merged hermione-4b
llama-server -m hermione-4b-Q4_K_M.gguf --jinja --port 8080
```

The `.gguf` file is what Hermione downloads and runs. To publish it for Pro
users, attach it to a GitHub release and set `HERMIONE_MODEL_URL` (and
`HERMIONE_MODEL_SHA256`) when building the app; see [pro.md](pro.md).

## Mac or RunPod?

| | MacBook Air | RunPod RTX 4090 |
| --- | --- | --- |
| Cost | Free | ~$0.34/hour (≈ $2–6 per run) |
| 2B model, 8k examples | Overnight | Under an hour |
| 4B model, 30k examples | Too slow to iterate | 1–2 hours |
| Privacy | Never leaves the laptop | Synthetic data only, so it's fine |
| Best for | First experiments, small tweaks | Sweeps, bigger models, final runs |

A good routine: try ideas on the Air with `tiny` or `air8`, then run the
winning settings once on RunPod with more data.

## Tips that matter

- **Keep "no tool" examples.** Small models forget how to just answer ("what's
  a sprint?") after fine-tuning. The generator now includes chat and
  clarifying-question examples for this. Don't remove them.
- **Change the app, regenerate the data.** After you add or change a tool,
  run `pnpm ai:schema` and regenerate, or the model will learn the old tools.
- **Don't train on your real projects** unless you mean to. The data is
  synthetic by default.

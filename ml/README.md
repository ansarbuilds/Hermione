# Hermione model training kit

Fine-tune a small open model to drive Hermione's assistant. The full plan,
RunPod steps and budget are in [`docs/ai-assistant.md`](../docs/ai-assistant.md);
training on a MacBook Air is in [`docs/training-on-a-mac.md`](../docs/training-on-a-mac.md).

Use Apache-2.0 bases (Qwen3.5 2B, Qwen3 4B Instruct 2507, Gemma 4) for anything you
sell. Qwen2.5-3B is research-only.

| File | What it does |
| --- | --- |
| `tools.json` | The assistant's tools. Refresh with `pnpm ai:schema` after changing `packages/core/src/assistant/tools.ts` |
| `generate_dataset.py` | Writes synthetic requests and the tool calls that answer them (stdlib only) |
| `train.py` | LoRA / QLoRA fine-tune with Unsloth + TRL on a GPU (RunPod) |
| `train_mlx.py` | The same on an Apple Silicon Mac with MLX-LM ([guide](../docs/training-on-a-mac.md)) |
| `eval.py` | Scores any OpenAI-compatible server on held-out requests (stdlib only) |
| `export_gguf.sh` | Merged model to a quantized GGUF for llama.cpp and Ollama |
| `runpod.sh` | Training day in one command: data, base score, train, export, score against a pass mark, upload, the model list |
| `test_ml.py` | Checks the data and the scorer with no model (runs in CI) |

**Training day, step by step (for you or an agent): [`POD.md`](POD.md).**

**On a RunPod pod, everything at once:** `ml/runpod.sh` (settings at the top
of the file; `QUICK=1 ml/runpod.sh` for a smoke run first). It stops if a
model scores below the pass mark, and never needs your signing key: you sign
`ml/out/models.src.json` on your Mac afterwards.

```bash
pnpm ai:schema                                   # from the repo root
python3 ml/generate_dataset.py --count 30000     # -> ml/data/{train,val,test}.jsonl  (add --web for the web model)
# on a GPU (RunPod):
pip install -r ml/requirements.txt
python3 ml/train.py --model unsloth/Qwen3.5-2B --out runs/q35-2b
ml/export_gguf.sh runs/q35-2b/merged hermione-2b
# or on a Mac:
python3 ml/train_mlx.py --preset air16
# anywhere the model is served:
python3 ml/eval.py --base-url http://127.0.0.1:8080 --model hermione --data ml/data/test.jsonl
```

Then in Hermione: **Settings → Assistant → Your model**.

When you add a tool, add a generator for it in `generate_dataset.py` too, and
keep the engine, the executor and the generator in step.

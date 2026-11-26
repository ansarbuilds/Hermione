# Hermione model training kit

Fine-tune a small open model to drive Hermione's assistant. The full plan,
RunPod steps and budget are in [`docs/ai-assistant.md`](../docs/ai-assistant.md).

| File | What it does |
| --- | --- |
| `tools.json` | The assistant's tools. Refresh with `pnpm ai:schema` after changing `apps/web/lib/assistant/tools.ts` |
| `generate_dataset.py` | Writes synthetic requests and the tool calls that answer them (stdlib only) |
| `train.py` | LoRA / QLoRA fine-tune with Unsloth + TRL on a GPU |
| `eval.py` | Scores any OpenAI-compatible server on held-out requests (stdlib only) |
| `export_gguf.sh` | Merged model to a quantized GGUF for llama.cpp and Ollama |

```bash
pnpm ai:schema                                   # from the repo root
python3 ml/generate_dataset.py --count 30000     # -> ml/data/{train,val,test}.jsonl
# on a GPU (RunPod):
pip install -r ml/requirements.txt
python3 ml/train.py --model unsloth/Qwen2.5-3B-Instruct --out runs/q3
ml/export_gguf.sh runs/q3/merged hermione-3b
# anywhere the model is served:
python3 ml/eval.py --base-url http://127.0.0.1:8080 --model hermione --data ml/data/test.jsonl
```

Then in Hermione: **Settings → Assistant → Your model**.

When you add a tool, add a generator for it in `generate_dataset.py` too, and
keep the engine, the executor and the generator in step.

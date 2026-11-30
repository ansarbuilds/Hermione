#!/usr/bin/env python3
"""
Fine-tune Hermione's model on a Mac (Apple Silicon) with MLX-LM. No GPU rental.

    pip install -r requirements-mac.txt
    python3 generate_dataset.py --count 8000
    python3 train_mlx.py --preset air8                   # 8 GB MacBook Air: Qwen3.5 2B, 4-bit
    python3 train_mlx.py --preset air16                  # 16 GB: Qwen3 4B Instruct, 4-bit
    python3 train_mlx.py --preset tiny --train-limit 500  # 10-minute smoke test

What it does:
  1. Converts data/{train,val,test}.jsonl into the layout MLX-LM reads
     (data/mlx/{train,valid,test}.jsonl, tool-call arguments as objects).
  2. Runs `mlx_lm.lora` with the prompt masked, so the model learns to write
     answers, not to repeat requests.
  3. Fuses the adapter into a full 16-bit model in runs/<name>/merged, ready for
     ./export_gguf.sh runs/<name>/merged hermione-2b

Interrupted? Run the same command with --resume to continue from the last
saved adapter. Training stops cleanly with Ctrl-C; the last checkpoint stays.
"""
from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent

# Tuned to stay inside each Mac's memory with room for the system. "layers" is
# how many transformer blocks get LoRA adapters (fewer = less memory). Every
# example carries the app's full tool list (~8k tokens), so max_len has to hold
# all of it or the answer is cut off; mlx_lora_tail.py keeps that affordable.
PRESETS = {
    # Apache-2.0 bases only, so the result can be sold. Qwen2.5-3B is research-only.
    "air8": dict(model="mlx-community/Qwen3.5-2B-4bit", batch=1, layers=8, max_len=8704, iters=2000, rank=8),
    "air16": dict(model="mlx-community/Qwen3-4B-Instruct-2507-4bit", batch=1, layers=16, max_len=8704, iters=2000, rank=16),
    "pro32": dict(model="Qwen/Qwen3-4B-Instruct-2507", batch=2, layers=24, max_len=8704, iters=3000, rank=16),
    "tiny": dict(model="mlx-community/Qwen3-1.7B-4bit", batch=1, layers=8, max_len=8704, iters=300, rank=8),
}


def convert(src: Path, dst: Path, limit: int | None):
    """MLX-LM chat format: {"messages": [...], "tools": [...]}, arguments as objects."""
    dst.parent.mkdir(parents=True, exist_ok=True)
    count = 0
    with open(src, encoding="utf-8") as fin, open(dst, "w", encoding="utf-8") as fout:
        for line in fin:
            row = json.loads(line)
            row.pop("meta", None)
            for message in row["messages"]:
                for call in message.get("tool_calls") or []:
                    if isinstance(call["function"]["arguments"], str):
                        call["function"]["arguments"] = json.loads(call["function"]["arguments"])
                if message.get("content") is None:
                    message["content"] = ""
            fout.write(json.dumps(row, ensure_ascii=False) + "\n")
            count += 1
            if limit and count >= limit:
                break
    return count


def mlx(command: str, args: list[str]):
    exe = shutil.which(f"mlx_lm.{command}")
    cmd = [exe, *args] if exe else [sys.executable, "-m", f"mlx_lm.{command}", *args]
    print("\n$ " + " ".join(cmd) + "\n", flush=True)
    subprocess.run(cmd, check=True)


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--preset", choices=sorted(PRESETS), default="air8")
    p.add_argument("--model", help="Hugging Face id or local path (overrides the preset)")
    p.add_argument("--data", default=str(HERE / "data"))
    p.add_argument("--out", help="Output folder (default runs/<preset>)")
    p.add_argument("--iters", type=int)
    p.add_argument("--batch", type=int)
    p.add_argument("--layers", type=int)
    p.add_argument("--rank", type=int)
    p.add_argument("--max-len", type=int)
    p.add_argument("--lr", type=float, default=5e-5)  # 1e-4 drifted upward after ~450 steps at batch 1
    p.add_argument("--train-limit", type=int, help="Use only the first N training examples (quick pilots)")
    p.add_argument("--resume", action="store_true", help="Continue from runs/<name>/adapter")
    p.add_argument("--skip-fuse", action="store_true")
    args = p.parse_args()

    if sys.platform != "darwin":
        sys.exit("MLX runs on Apple Silicon Macs. On a GPU machine use train.py.")
    try:
        import mlx_lm  # noqa: F401
    except ImportError:
        sys.exit("Install MLX-LM first:  pip install -r requirements-mac.txt")

    cfg = dict(PRESETS[args.preset])
    for key in ("model", "iters", "batch", "layers", "rank", "max_len"):
        value = getattr(args, key)
        if value is not None:
            cfg[key] = value
    out = Path(args.out or HERE / "runs" / args.preset)
    adapter = out / "adapter"
    out.mkdir(parents=True, exist_ok=True)

    data = Path(args.data)
    if not (data / "train.jsonl").exists():
        sys.exit(f"No {data/'train.jsonl'}. Run:  python3 generate_dataset.py --count 8000")
    mlx_data = data / "mlx"
    n_train = convert(data / "train.jsonl", mlx_data / "train.jsonl", args.train_limit)
    n_val = convert(data / "val.jsonl", mlx_data / "valid.jsonl", 400)
    convert(data / "test.jsonl", mlx_data / "test.jsonl", 400)
    print(f"{n_train} training and {n_val} validation examples -> {mlx_data}")

    # MLX-LM reads a YAML config; JSON is valid YAML, so no extra dependency.
    config = {
        "model": cfg["model"],
        "train": True,
        "data": str(mlx_data),
        "fine_tune_type": "lora",
        "mask_prompt": True,
        "batch_size": cfg["batch"],
        "iters": cfg["iters"],
        "learning_rate": args.lr,
        # Warm up, then ease the rate down: one example per step is noisy, and a
        # constant rate made the loss climb back up partway through.
        "lr_schedule": {
            "name": "cosine_decay",
            "arguments": [args.lr, max(1, cfg["iters"] - min(50, cfg["iters"] // 10)), args.lr / 10],
            "warmup": min(50, cfg["iters"] // 10),
            "warmup_init": args.lr / 10,
        },
        "num_layers": cfg["layers"],
        "max_seq_length": cfg["max_len"],
        "grad_checkpoint": True,
        "adapter_path": str(adapter),
        "steps_per_report": 10,
        "steps_per_eval": 250,
        "val_batches": 15,
        "save_every": 100,
        "seed": 7,
        "lora_parameters": {"rank": cfg["rank"], "scale": 20.0, "dropout": 0.0},
    }
    if args.resume and (adapter / "adapters.safetensors").exists():
        config["resume_adapter_file"] = str(adapter / "adapters.safetensors")
    config_path = out / "lora_config.yaml"
    config_path.write_text(json.dumps(config, indent=2))
    print(json.dumps(config, indent=2))

    # mlx_lm.lora with a loss that only scores the answer (see mlx_lora_tail.py).
    cmd = [sys.executable, str(HERE / "mlx_lora_tail.py"), "--config", str(config_path)]
    print("\n$ " + " ".join(cmd) + "\n", flush=True)
    subprocess.run(cmd, check=True)

    if not args.skip_fuse:
        merged = out / "merged"
        # --dequantize writes 16-bit weights that llama.cpp's converter accepts.
        mlx("fuse", ["--model", cfg["model"], "--adapter-path", str(adapter), "--save-path", str(merged), "--dequantize"])
        print(f"\nMerged model: {merged}")
        print(f"Next:  ./export_gguf.sh {merged} hermione-{args.preset}")
        print(f"Quick check without exporting:  mlx_lm.server --model {merged} --port 8080")


if __name__ == "__main__":
    main()

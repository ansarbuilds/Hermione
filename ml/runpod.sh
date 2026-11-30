#!/usr/bin/env bash
# Training day in one command, on a RunPod GPU pod (D4 in docs/plan.md):
#
#   cd Hermione && ml/runpod.sh
#
# For each model (Hermione AI and Hermione AI + Web, 2B and 4B by default) it:
#   1. writes the training data (ml/generate_dataset.py),
#   2. scores the untrained base model, for comparison,
#   3. trains (ml/train.py), exports a 4-bit GGUF (ml/export_gguf.sh),
#   4. scores the trained one; below the pass mark it stops and says so,
#   5. uploads the file to Hugging Face if HF_REPO and HF_TOKEN are set,
#   6. writes ml/out/models.src.json, the list the app downloads from.
#
# Then on your Mac (the signing key never goes to the pod):
#   node scripts/license.mjs sign-manifest ml/out/models.src.json models.json
#   gh release upload <latest tag> models.json
#
# Settings, as environment variables:
#   SIZES="2b 4b"        which sizes to train
#   KINDS="ai ai-web"    Hermione AI, Hermione AI + Web
#   COUNT=30000          training examples per model
#   EPOCHS=2
#   MIN_EXACT=0.85       pass mark: share of held-out requests exactly right
#   HF_REPO=you/hermione-models   where to upload (needs HF_TOKEN); else upload by hand
#   QUICK=1              a smoke run: 600 examples, a few steps, no pass mark
set -euo pipefail
export PIP_BREAK_SYSTEM_PACKAGES=1

ROOT=$(cd "$(dirname "$0")/.." && pwd)
ML="$ROOT/ml"
OUT="$ML/out"
SIZES=${SIZES:-"2b 4b"}
KINDS=${KINDS:-"ai ai-web"}
COUNT=${COUNT:-30000}
EPOCHS=${EPOCHS:-2}
MIN_EXACT=${MIN_EXACT:-0.85}
PORT=${PORT:-8091}
if [ "${QUICK:-}" = 1 ]; then COUNT=600; EPOCHS=0.05; MIN_EXACT=0; fi

base_model() { case $1 in 2b) echo "unsloth/Qwen3.5-2B" ;; 4b) echo "Qwen/Qwen3-4B-Instruct-2507" ;; *) echo "Unknown size $1" >&2; exit 1 ;; esac; }
base_gguf() {
  case $1 in
    2b) echo "${BASE_GGUF_2B:-https://huggingface.co/unsloth/Qwen3.5-2B-GGUF/resolve/main/Qwen3.5-2B-Q4_K_M.gguf}" ;;
    4b) echo "${BASE_GGUF_4B:-https://huggingface.co/unsloth/Qwen3-4B-Instruct-2507-GGUF/resolve/main/Qwen3-4B-Instruct-2507-Q4_K_M.gguf}" ;;
  esac
}
memory() { case $1 in 2b) echo 8 ;; 4b) echo 16 ;; esac; }

say() { printf '\n\033[1m== %s\033[0m\n' "$*"; }

mkdir -p "$OUT"
cd "$ML"

say "Installing the training tools"
python3 -c "import unsloth" 2>/dev/null || pip install -q -r requirements.txt
# Unsloth can pull a PyTorch built for a newer CUDA than the pod's driver (e.g. a
# CUDA 13 build on a 12.8 driver), and then no GPU is visible. Match the driver.
if ! python3 -c "import torch, sys; sys.exit(0 if torch.cuda.is_available() else 1)" 2>/dev/null; then
  cuda=$(nvidia-smi | grep -oE "CUDA Version: [0-9]+\.[0-9]+" | grep -oE "[0-9]+\.[0-9]+")
  case $cuda in 13.*) wheel=cu130 ;; 12.[89]) wheel=cu128 ;; 12.[67]) wheel=cu126 ;; *) wheel=cu124 ;; esac
  say "PyTorch can't see the GPU (driver CUDA $cuda): installing the $wheel build"
  # Uninstall first: a newer torch than the $wheel index carries counts as "already satisfied".
  pip uninstall -y -q torch torchvision torchaudio
  pip install -q --index-url "https://download.pytorch.org/whl/$wheel" torch torchvision torchaudio
  python3 -c "import torch; assert torch.cuda.is_available(), 'still no GPU'; print('PyTorch', torch.__version__, 'sees', torch.cuda.get_device_name(0))"
fi

say "Preparing llama.cpp"
(cd "$OUT" && bash "$ML/export_gguf.sh" --setup-only)

say "Writing the training data ($COUNT examples each)"
python3 generate_dataset.py --count "$COUNT" --out "$OUT/data-ai"
python3 generate_dataset.py --count "$COUNT" --out "$OUT/data-ai-web" --web

# The export script builds llama.cpp's tools, llama-server among them.
serve() {
  local file=$1
  local server; server=$(command -v llama-server || echo "$OUT/llama.cpp/build/bin/llama-server")
  "$server" -m "$file" --jinja --port "$PORT" -c 8192 -ngl 99 >"$OUT/server.log" 2>&1 &
  SERVER=$!
  for _ in $(seq 1 120); do
    curl -sf "http://127.0.0.1:$PORT/health" >/dev/null && return 0
    sleep 2
  done
  echo "llama-server didn't start; see $OUT/server.log" >&2
  exit 1
}
stop() { kill "${SERVER:-0}" 2>/dev/null || true; wait "${SERVER:-0}" 2>/dev/null || true; }
trap stop EXIT

score() { # file data report [extra eval flags]
  local file=$1 data=$2 report=$3; shift 3
  serve "$file"
  local status=0
  python3 eval.py --base-url "http://127.0.0.1:$PORT" --model hermione --data "$data/test.jsonl" --report "$report" "$@" || status=$?
  stop
  return $status
}

ENTRIES="$OUT/entries.jsonl"
: >"$ENTRIES"
for size in $SIZES; do
  for kind in $KINDS; do
    name="hermione-$size$([ "$kind" = ai-web ] && echo -web || true)"
    data="$OUT/data-$kind"
    run="$OUT/runs/$name"
    mkdir -p "$run"

    say "$name: scoring the untrained base model"
    base_file="$OUT/base-$size.gguf"
    if [ ! -f "$base_file" ]; then
      curl -fL --retry 3 -o "$base_file.tmp" "$(base_gguf "$size")"
      mv "$base_file.tmp" "$base_file"
    fi
    score "$base_file" "$data" "$run/base.json" || true

    say "$name: training $(base_model "$size")"
    python3 train.py --model "$(base_model "$size")" --data "$data" --out "$run" --epochs "$EPOCHS"

    say "$name: exporting"
    (cd "$OUT" && bash "$ML/export_gguf.sh" "$run/merged" "$name")
    file="$OUT/$name-Q4_K_M.gguf"

    say "$name: scoring the trained model (pass mark $MIN_EXACT)"
    compare_args=()
    [ -f "$run/base.json" ] && compare_args=(--compare "$run/base.json")
    if ! score "$file" "$data" "$run/trained.json" "${compare_args[@]}" --min-exact "$MIN_EXACT"; then
      echo "$name is below the pass mark. Look at the misses above, improve the data, and run again; nothing was published." >&2
      exit 1
    fi

    url=""
    if [ -n "${HF_REPO:-}" ] && [ -n "${HF_TOKEN:-}" ]; then
      say "$name: uploading to $HF_REPO"
      pip install -q huggingface_hub
      python3 - "$HF_REPO" "$file" "$(basename "$file")" <<'PY'
import os, sys
from huggingface_hub import HfApi
repo_id, path, dest = sys.argv[1:]
HfApi(token=os.environ["HF_TOKEN"]).upload_file(path_or_fileobj=path, path_in_repo=dest, repo_id=repo_id, repo_type="model")
PY
      url="https://huggingface.co/$HF_REPO/resolve/main/$(basename "$file")"
    fi
    python3 - "$file" "$name" "$size" "$kind" "$url" "$(memory "$size")" "$run/trained.json" >>"$ENTRIES" <<'PY'
import hashlib, json, os, sys
file, name, size, kind, url, memory, report = sys.argv[1:]
digest = hashlib.sha256()
with open(file, "rb") as handle:
    for block in iter(lambda: handle.read(1 << 20), b""):
        digest.update(block)
with open(report) as handle:
    exact = json.load(handle)["exact"]
label = "Hermione AI + Web" if kind == "ai-web" else "Hermione AI"
print(json.dumps({
    "id": name,
    "name": f"{label} {size.upper()}",
    "detail": f"Trained for Hermione, 4-bit. Gets {exact:.0%} of test requests exactly right",
    "kind": kind,
    "file": os.path.basename(file),
    "url": url or f"REPLACE-with-the-https-address-of-{os.path.basename(file)}",
    "size": os.path.getsize(file),
    "sha256": digest.hexdigest(),
    "license": "Apache-2.0",
    "minMemoryGb": int(memory),
    "recommended": size == "2b" and kind == "ai",
}))
PY
  done
done

python3 - "$ENTRIES" "$OUT/models.src.json" <<'PY'
import json, sys
entries = [json.loads(line) for line in open(sys.argv[1]) if line.strip()]
json.dump({"version": 1, "models": entries}, open(sys.argv[2], "w"), indent=2)
PY

say "Done"
echo "Models in $OUT, their list in $OUT/models.src.json."
grep -q REPLACE "$OUT/models.src.json" && echo "Upload the .gguf files somewhere public over https and put their addresses in models.src.json first."
echo "Then, on your Mac:"
echo "  node scripts/license.mjs sign-manifest ml/out/models.src.json models.json"
echo "  gh release upload <latest tag> models.json"
echo "Stop the pod when you've copied what you need."

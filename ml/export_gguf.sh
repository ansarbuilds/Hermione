#!/usr/bin/env bash
# Turn a merged model into a GGUF file the desktop app can run with llama.cpp.
#   ./export_gguf.sh runs/air16/merged hermione-4b
# Produces hermione-2b-Q4_K_M.gguf (about 1.3 GB for 2B, 2.5 GB for 4B) and an Ollama Modelfile.
# Also prints its SHA-256 for HERMIONE_MODEL_SHA256.
set -euo pipefail
export PIP_BREAK_SYSTEM_PACKAGES=1
export PATH="/usr/local/cuda/bin:$PATH"
SETUP_ONLY=0
if [ "${1:-}" = "--setup-only" ]; then
  SETUP_ONLY=1
else
  MERGED=${1:?path to the merged model}
  NAME=${2:-hermione}
fi
QUANT=${QUANT:-Q4_K_M}

if [ ! -d llama.cpp ]; then
  git clone --depth 1 https://github.com/ggml-org/llama.cpp
  if python3 -c "import torch" 2>/dev/null; then
    pip install -q gguf sentencepiece protobuf
  else
    pip install -q -r llama.cpp/requirements/requirements-convert_hf_to_gguf.txt
  fi
fi

# Use Homebrew's llama.cpp on a Mac if it's there; otherwise build the tools
# (CUDA on a GPU pod, Metal by default on a Mac; needs cmake).
QUANTIZE=$(command -v llama-quantize || true)
if [ -z "$QUANTIZE" ]; then
  if [ ! -x llama.cpp/build/bin/llama-quantize ] || [ ! -x llama.cpp/build/bin/llama-server ]; then
    GPU_FLAG=""
    if command -v nvcc >/dev/null; then
      GPU_FLAG="-DGGML_CUDA=ON -DCMAKE_CUDA_ARCHITECTURES=native"
    fi
    cmake -S llama.cpp -B llama.cpp/build $GPU_FLAG >/dev/null
    # A bare -j starts every compile at once; CUDA kernels need ~3 GB each and
    # get killed on a pod with less memory than that. One job per 4 GB, at most one per core.
    cores=$(nproc 2>/dev/null || sysctl -n hw.ncpu)
    gb=$(awk '/MemAvailable/ {print int($2 / 1048576)}' /proc/meminfo 2>/dev/null || echo 16)
    jobs=$(( gb / 4 < cores ? gb / 4 : cores )); [ "$jobs" -ge 1 ] || jobs=1
    cmake --build llama.cpp/build --target llama-quantize llama-server -j "$jobs" >/dev/null
  fi
  QUANTIZE=llama.cpp/build/bin/llama-quantize
fi

if [ "$SETUP_ONLY" = 1 ]; then
  exit 0
fi

python3 llama.cpp/convert_hf_to_gguf.py "$MERGED" --outtype f16 --outfile "$NAME-f16.gguf"
"$QUANTIZE" "$NAME-f16.gguf" "$NAME-$QUANT.gguf" "$QUANT"
rm "$NAME-f16.gguf"

cat > Modelfile <<MODEL
FROM ./$NAME-$QUANT.gguf
PARAMETER temperature 0.1
PARAMETER num_ctx 8192
MODEL

sha256_file() {
  if command -v sha256sum >/dev/null; then
    sha256sum "$1" | cut -d" " -f1
  else
    shasum -a 256 "$1" | cut -d" " -f1
  fi
}

echo "Done: $NAME-$QUANT.gguf"
echo "SHA-256: $(sha256_file "$NAME-$QUANT.gguf")"
echo "Serve it:  llama-server -m $NAME-$QUANT.gguf --jinja --port 8080"
echo "Or Ollama: ollama create hermione -f Modelfile && ollama serve"

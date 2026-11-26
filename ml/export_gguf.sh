#!/usr/bin/env bash
# Turn a merged model into a GGUF file the desktop app can run with llama.cpp.
#   ./export_gguf.sh runs/qwen3b/merged hermione-3b
# Produces hermione-3b-Q4_K_M.gguf (about 2 GB for 3B, 1 GB for 1.5B) and an Ollama Modelfile.
set -euo pipefail
MERGED=${1:?path to the merged model}
NAME=${2:-hermione}
QUANT=${QUANT:-Q4_K_M}

if [ ! -d llama.cpp ]; then
  git clone --depth 1 https://github.com/ggml-org/llama.cpp
  pip install -r llama.cpp/requirements/requirements-convert_hf_to_gguf.txt
  cmake -S llama.cpp -B llama.cpp/build -DGGML_CUDA=ON >/dev/null
  cmake --build llama.cpp/build --target llama-quantize llama-server -j >/dev/null
fi

python3 llama.cpp/convert_hf_to_gguf.py "$MERGED" --outtype f16 --outfile "$NAME-f16.gguf"
llama.cpp/build/bin/llama-quantize "$NAME-f16.gguf" "$NAME-$QUANT.gguf" "$QUANT"
rm "$NAME-f16.gguf"

cat > Modelfile <<MODEL
FROM ./$NAME-$QUANT.gguf
PARAMETER temperature 0.1
PARAMETER num_ctx 8192
MODEL

echo "Done: $NAME-$QUANT.gguf"
echo "Serve it:  llama.cpp/build/bin/llama-server -m $NAME-$QUANT.gguf --jinja --port 8080"
echo "Or Ollama: ollama create hermione -f Modelfile && ollama serve"

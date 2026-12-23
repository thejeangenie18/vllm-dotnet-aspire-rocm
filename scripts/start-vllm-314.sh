#!/usr/bin/env bash
# Temporary launcher for validating the rebuilt ROCm environment.

set -euo pipefail

root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)"
venv="$root/.venv-314"

if [[ ! -x "$venv/bin/vllm" ]]; then
    echo "Error: $venv/bin/vllm not found." >&2
    exit 1
fi

unset ROCM_PATH LD_LIBRARY_PATH PYTHONHOME
export PYTHONPATH="$venv/lib/python3.14/site-packages/_rocm_sdk_core/share/amd_smi"
export FLASH_ATTENTION_TRITON_AMD_ENABLE=TRUE

case "${1:-chat}" in
    chat)
        exec "$venv/bin/vllm" serve Qwen/Qwen2.5-1.5B-Instruct \
            --host 127.0.0.1 \
            --port 8000 \
            --max-model-len 8192 \
            --gpu-memory-utilization 0.65 \
            --enable-auto-tool-choice \
            --tool-call-parser hermes \
            --enforce-eager
        ;;
    embeddings)
        exec "$venv/bin/vllm" serve Qwen/Qwen3-Embedding-0.6B \
            --host 127.0.0.1 \
            --port 8001 \
            --runner pooling \
            --max-model-len 8192 \
            --gpu-memory-utilization 0.25 \
            --enforce-eager
        ;;
    *)
        echo "Usage: bash scripts/start-vllm-314.sh [chat|embeddings]" >&2
        exit 1
        ;;
esac

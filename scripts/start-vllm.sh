#!/usr/bin/env bash
# Start vLLM servers for the template
# Run from the repository root: bash scripts/start-vllm.sh
# Use two terminals - one for chat, one for embeddings

set -euo pipefail

MODE="${1:-chat}"

# Activate venv
source .venv/bin/activate

# Required ROCm environment
unset ROCM_PATH LD_LIBRARY_PATH
site_packages=$(.venv/bin/python -c 'import sysconfig; print(sysconfig.get_path("purelib"))')
export PYTHONPATH="$site_packages/_rocm_sdk_core/share/amd_smi${PYTHONPATH:+:$PYTHONPATH}"
export FLASH_ATTENTION_TRITON_AMD_ENABLE=TRUE

case "$MODE" in
    chat)
        echo "Starting CHAT server on port 8000..."
        echo "Model: Qwen/Qwen2.5-1.5B-Instruct (text-only; Qwen3-VL OOM bug on ROCm)"
        echo "VRAM: ~65% of 12 GB with --enforce-eager"
        echo ""
        vllm serve Qwen/Qwen2.5-1.5B-Instruct \
            --host 127.0.0.1 \
            --port 8000 \
            --max-model-len 8192 \
            --gpu-memory-utilization 0.65 \
            --enable-auto-tool-choice \
            --tool-call-parser hermes \
            --enforce-eager
        ;;
    embeddings)
        echo "Starting EMBEDDINGS server on port 8001..."
        echo "Model: Qwen/Qwen3-Embedding-0.6B"
        echo "VRAM: ~25% of 12 GB with --enforce-eager"
        echo ""
        vllm serve Qwen/Qwen3-Embedding-0.6B \
            --host 127.0.0.1 \
            --port 8001 \
            --runner pooling \
            --max-model-len 8192 \
            --gpu-memory-utilization 0.25 \
            --enforce-eager
        ;;
    *)
        echo "Usage: bash scripts/start-vllm.sh [chat|embeddings]"
        echo ""
        echo "Run in TWO terminals:"
        echo "  Terminal 1: bash scripts/start-vllm.sh chat"
        echo "  Terminal 2: bash scripts/start-vllm.sh embeddings"
        exit 1
        ;;
esac

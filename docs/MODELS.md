# Model Selection Guide

## Chat Models (Text-Only)

**Note:** A Qwen3-VL configuration requested 256 GiB on the tested ROCm stack. This does not establish that all vision models or ROCm configurations fail.

These models can chat and process Markdown documents.

| Model | VRAM | Context | Best For |
|-------|------|---------|----------|
| `Qwen/Qwen2.5-1.5B-Instruct` | ~3 GB | 32K | 12 GB GPUs, fast inference (verified working) |
| `Qwen/Qwen2.5-3B-Instruct` | ~6 GB | 32K | 16 GB GPUs, better quality |
| `Qwen/Qwen2.5-7B-Instruct` | ~14 GB | 32K | 24 GB+ GPUs, best quality |

### 12 GB VRAM Setup (Verified Working)

```bash
bash scripts/start-vllm.sh chat
```

### 16 GB VRAM Setup

```bash
vllm serve Qwen/Qwen2.5-3B-Instruct \
    --gpu-memory-utilization 0.75 \
    --max-model-len 8192 \
    --enforce-eager \
    --enable-auto-tool-choice \
    --tool-call-parser hermes
```

## Embedding Models

Used for semantic search over documents.

| Model | VRAM | Dimensions | Notes |
|-------|------|------------|-------|
| `Qwen/Qwen3-Embedding-0.6B` | ~3 GB | 1024 | Default, verified working |

**Important:** The embedding model's vector dimensions must match `IngestedChunk.VectorDimensions` in the code.

### Changing Embedding Models

1. Update `VLLM:EmbeddingModel`
2. Update `VectorDimensions` in `VllmChat.Web/Services/IngestedChunk.cs`
3. Back up or rebuild the existing vector store only after approval; it resides under the user's local application data in `VllmChat/vector-store.db`

### 12 GB VRAM Setup (Verified Working)

```bash
bash scripts/start-vllm.sh embeddings
```

The clean-install smoke test ran each server separately. Running both together depends on available VRAM and the server settings.

## Vision-Language Models

**Status:** Not validated on the example stack

Vision models like Qwen3-VL can read PDF pages as images, but the tested Qwen3-VL configuration failed with:
```
Memory allocation error: Cannot allocate 256 GiB
```

The following are candidates, not verified compatibility claims:

| Model | VRAM | Context | Best For |
|-------|------|---------|----------|
| `Qwen/Qwen3-VL-2B-Instruct` | ~5 GB | 32K | 12 GB GPUs (when fixed) |
| `Qwen/Qwen3-VL-4B-Instruct` | ~9 GB | 32K | 16 GB GPUs (when fixed) |
| `Qwen/Qwen3-VL-8B-Instruct` | ~17 GB | 32K | 24 GB+ GPUs (when fixed) |

## Alternative Models

### Quantized Models (Lower VRAM)

AWQ/GPTQ quantized models use less VRAM:

```bash
vllm serve Qwen/Qwen2.5-7B-Instruct-AWQ \
    --gpu-memory-utilization 0.75 \
    --enforce-eager
```

**Note:** Quantization may reduce quality slightly.

## Model Downloads

Models are downloaded from Hugging Face on first use.

**Pre-download (optional):**
```bash
huggingface-cli download Qwen/Qwen2.5-1.5B-Instruct
```

**Use a Hugging Face token** (for rate limits):
```bash
export HF_TOKEN=your_token_here
```

## Model Compatibility

This template requires an OpenAI-compatible API (provided by vLLM). The web app loads and searches documents before each response; document retrieval does not depend on the chat model selecting tools.

The example uses a Qwen2.5-Instruct model with the Hermes parser enabled for optional tool-calling experiments. PDF ingestion requires a compatible image-capable model; other vision models may also work.

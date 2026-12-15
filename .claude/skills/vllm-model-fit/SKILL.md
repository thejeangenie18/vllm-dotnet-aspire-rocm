---
name: vllm-model-fit
description: >-
  Estimate AMD GPU VRAM fit for vLLM chat, vision, and embedding models. Use for
  "will this model fit", 12GB/16GB/24GB budgets, quantization choices, context/KV
  cache sizing, running chat plus embeddings together, and model recommendations.
  Produces transparent estimates and a real inference validation plan.
license: MIT
metadata:
  sources: docs/REFERENCES.md
---

# vLLM Model Fit

A model name and parameter count are not enough to promise a fit. Estimate weights, KV cache, runtime allowance, other GPU reservations, and spare capacity separately, then validate with the exact serving stack.

## Inputs

Ask only for missing essentials:

- GPU VRAM in GiB and whether it also drives a display
- local model directory, or parameter count plus architecture metadata
- required capability: text, vision, tool calling, or embeddings
- target context and dtype/quantization
- other model servers or GPU workloads to reserve

For a local Hugging Face directory, `scripts/model_fit.py` reads `config.json` and safetensors metadata directly. It does not import PyTorch, download files, or inspect the GPU.

## Estimate

From the repository root:

```bash
python3 -I .claude/skills/vllm-model-fit/scripts/model_fit.py \
  --model-dir /path/to/model \
  --vram-gib 12 \
  --context 8192 \
  --other-reservation-gib 3
```

To estimate VRAM when model files are not local or `--model-dir` fails on missing weights, use `--parameters-b` with explicit architecture values instead of guessing:

```bash
.venv/bin/python -I .claude/skills/vllm-model-fit/scripts/model_fit.py \
  --parameters-b 1.5 --layers 28 --kv-heads 2 --head-dim 128 \
  --vram-gib 12 --context 8192 --weight-dtype bf16
```

Use `--json` for automation. `--runtime-overhead-gib` is an explicit estimate, not a measured vLLM constant. `--gpu-memory-utilization` sets the capacity budget; it does not reserve memory by itself.

## Interpretation

- **Fits with headroom**: estimate leaves at least the greater of 0.5 GiB or 5% VRAM.
- **Tight**: positive headroom below that margin; expect sensitivity to context, vision inputs, fragmentation, and runtime changes.
- **Does not fit**: estimated requirement exceeds the budget.
- **Unknown**: architecture or weight metadata is missing. Obtain it rather than fabricating a result.

For two servers, estimate each with an appropriate reservation for the other, then compare their combined requirement with total VRAM. Per-server utilization fractions are not additive guarantees.

## Recommend in this order

1. Reduce maximum context.
2. Stop or sequentially run other model servers.
3. Choose a smaller model with the required capability.
4. Consider `--enforce-eager` when CUDA/HIP graph capture is the pressure point, accepting potential throughput loss.
5. Consider a supported quantized weight format, noting quality and kernel compatibility. Weight quantization does not automatically reduce KV-cache dtype.
6. Only then investigate a different vLLM/ROCm build; do not suggest a source rebuild as the first remedy.

## Validate

The final answer must distinguish estimate from observation. Propose one bounded chat/embedding inference request and, for vision, one image request. Record the actual model ID, serving arguments, peak VRAM if measurable, and result. Check model-specific support and its license on the model publisher's page before redistribution advice.

## Sources

Serving and memory guidance: [vLLM](https://github.com/vllm-project/vllm) (Apache-2.0). Aspire model wiring: [vllm-dotnet-aspire](https://github.com/luisquintanilla/vllm-dotnet-aspire) (MIT). ROCm build escalation: [TheRock](https://github.com/ROCm/TheRock) (MIT). Full citations: `docs/REFERENCES.md`.
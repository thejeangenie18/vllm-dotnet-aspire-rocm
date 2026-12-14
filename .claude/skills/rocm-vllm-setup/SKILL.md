---
name: rocm-vllm-setup
description: >-
  Initialize and configure this ROCm vLLM/.NET Aspire template, prepare Python and
  model servers, select chat/embedding models, and perform approved start/stop or
  smoke-test steps. Use for first-time setup, reinstall planning, model downloads,
  launch failures requiring a fix, and LLM integration setup.
license: MIT
metadata:
  sources: docs/REFERENCES.md
---

# ROCm vLLM Setup

Set up one layer at a time and validate it before moving on. Installing packages, downloading models, changing configuration, and starting or stopping services are state-changing actions: name the exact command and target and obtain approval first.

## 1. Preflight (read-only)

Run `bash scripts/check-env.sh --venv`. Confirm the GPU architecture, supported OS/ROCm/PyTorch/vLLM combination, disk space, .NET SDK, Aspire CLI, and available VRAM. Use `vllm-model-fit` before selecting models.

Read the current `scripts/setup-python.sh`, `scripts/start-vllm.sh`, and `VllmChat.AppHost/AppHost.cs`. If their model IDs or memory arguments disagree, resolve that mismatch in the proposed plan instead of launching an ambiguous configuration.

## 2. Initialize or repair Python

Prefer the repository's `scripts/setup-python.sh` after reviewing it. It must install a coherent AMD ROCm wheel set, not a mixture of CUDA and ROCm packages. Confirm the package index, exact wheel versions, target GPU, and whether vLLM comes from a verified wheel or source build before running it.

Do not assume an unversioned `pip install vllm` is compatible with the ROCm PyTorch build. If the script does not pin a verified compatible vLLM, stop and tell the user what remains unverified. Never silently substitute packages from another local checkout or virtual environment.

After an approved install, verify imports and versions with `.venv/bin/python`. Report missing modules instead of installing additional packages ad hoc.

## 3. Configure models

Choose explicit values for:

- `VLLM:ChatModel` and chat endpoint (default loopback port 8000)
- `VLLM:EmbeddingModel` and embeddings endpoint (default loopback port 8001)
- maximum context, GPU memory utilization, eager mode, and tool-call parser
- vision support only if the selected model and ROCm/vLLM stack have passed an image inference test

Keep chat model IDs identical in AppHost connection strings and the server command. Keep embeddings dimensions identical to `IngestedChunk.VectorDimensions`. Changing embedding models requires a deliberate vector-store rebuild; never delete the database without approval and a backup plan.

## 4. Download and start

Model downloads can be large and may require a Hugging Face token. Ask before downloading, never echo the token, and do not write it into the repository.

Start host-managed chat and embeddings in separate supervised terminals using the reviewed `scripts/start-vllm.sh` commands. Bind to `127.0.0.1` unless external exposure is explicitly requested and secured. Only stop processes started for this task, or processes the user specifically asks to stop.

Wait for health and then run actual inference. Do not report readiness from process existence alone.

## 5. Start Aspire and validate end to end

After approval, restore/build the solution and run:

```bash
aspire run -- --VLLM:Device rocm-host
```

Use the endpoint assigned by Aspire. Validate the web page, a real chat response, and (if configured) an embeddings request. PDF transcription additionally requires a vision-capable chat model; a text-only fallback does not provide PDF vision extraction.

## 6. Repair workflow

Change one variable at a time. For package changes, capture current package versions first. For OOM, reduce context or sequentialize model servers before trying lower-level rebuilds. For source builds, follow [TheRock](https://github.com/ROCm/TheRock) (MIT) and [vLLM](https://github.com/vllm-project/vllm) (Apache-2.0) current documentation rather than remembered commands.

Record applied fixes in `builder_corrections_register.md` and `TODO.md` as required by the repository instructions. Setup advice without changes does not need a correction entry.

## Completion report

List each action as `DONE`, `BLOCKED`, or `NOT REQUESTED`, include actual model IDs/versions and inference results, and call out any unverified compatibility or manual step. Never claim a clean setup when a substitute environment or untested model was used.

## Sources

See `docs/REFERENCES.md` for all repository homepages and licenses.
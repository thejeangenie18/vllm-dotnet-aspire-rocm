---
name: rocm-vllm-doctor
description: >-
  Diagnose AMD ROCm, PyTorch, vLLM, and .NET Aspire setup or inference problems.
  Use whenever a user reports GPU detection failures, missing libraries, CUDA/ROCm
  package conflicts, vLLM startup errors, OOM, unhealthy ports, empty chat responses,
  embedding failures, or asks for an environment check. Defaults to read-only checks.
license: MIT
metadata:
  sources: docs/REFERENCES.md
---

# ROCm vLLM Doctor

Find the first failing layer and prove it with a small check. Avoid reinstalling or rebuilding until evidence shows that the current layer is faulty.

## Safety and scope

- Diagnosis is read-only: do not install/uninstall packages, stop processes, delete caches, or edit configuration without a separately approved action.
- Run from the repository root and use `.venv/bin/python` for package-dependent Python checks; the dependency-free model-fit estimator may use `python3` when `.venv` is absent. If `.venv` is absent, report the missing prerequisite for package checks rather than switching their interpreters.
- Do not print environment variables wholesale; they can contain tokens. Report only named, non-secret settings.
- In `rocm-host` mode, vLLM is host-managed. Aspire owns the web app, not model-server lifecycle.

## Layered workflow

### 1. Establish the request and ownership

Record the intended device mode, model IDs, expected ports, and the exact error. Read `VllmChat.AppHost/AppHost.cs`, `scripts/start-vllm.sh`, and active process arguments before comparing settings. If these sources disagree, report the mismatch instead of assuming the README is current.

### 2. Hardware and ROCm

Run `bash scripts/check-env.sh --venv`; add `--gfx1101` only when that GPU is explicitly required. This script warns about optional components, so interpret individual lines rather than treating every warning as fatal.

For deeper checks, capture output first:

```bash
rocminfo > /tmp/vllm-doctor-rocminfo.txt 2>&1
amd-smi 2>&1 || rocm-smi 2>&1
```

Check `/dev/kfd` and `/dev/dri/renderD*` access, the actual `gfx` target, and VRAM. A missing `amd-smi` is not proof that GPU access is broken.

### 3. Python and package compatibility

```bash
.venv/bin/python -I -c 'import torch; print(torch.__version__); print(torch.version.hip); print(torch.cuda.is_available()); print(torch.cuda.get_device_name(0) if torch.cuda.is_available() else "no GPU")'
.venv/bin/python -I -c 'import vllm; print(vllm.__version__)'
```

Distinguish import failure, no GPU visibility, and runtime OOM. Check package origins with `.venv/bin/python -m pip show torch torchvision torchaudio vllm` when available. Look for a single coherent ROCm stack; CUDA-only PyPI wheels and stray `flash_attn`/`torchcodec` packages can break imports. Do not uninstall anything during diagnosis.

### 4. Server health versus inference

Query `/v1/models` on the configured ports and record the returned model IDs. Then make a bounded real request appropriate to each server. Use `max_tokens` for chat and a short input for embeddings. Check HTTP status, response body, and server logs. A healthy model list alone is not an inference pass.

For connection refused, inspect listeners with `ss -tlnp`. For OOM, capture the full allocation message and current GPU consumers before suggesting memory changes.

### 5. Aspire and web application

Compare `ConnectionStrings:chat` and `ConnectionStrings:embeddings` with live endpoints. Verify the AppHost runs with `--VLLM:Device rocm-host` for host-managed servers. Check the actual web process port; launch profiles and Aspire can override expected URLs. The chat UI is Blazor Server, so there is no guarantee of an `/api/chat` REST route.

### 6. Memory and model-specific failures

Use `vllm-model-fit` for a budget. Treat `--enforce-eager`, lower context, and lower memory utilization as distinct levers and explain their trade-offs. Do not repeat a model-specific workaround as a universal rule.

For a Qwen3-VL abnormal allocation report, preserve the complete traceback, vLLM/PyTorch/ROCm versions, model revision, and exact arguments. Check current vLLM issues before claiming an upstream fix.

### 7. Advanced ROCm build failures

Escalate to [TheRock](https://github.com/ROCm/TheRock) (MIT) guidance only for compiler/runtime build issues. Identify GPU target, build preset, compiler, and whether the failure is configure, compile, link, or runtime. Do not turn a wheel compatibility problem into a source rebuild.

## Report format

| Layer | Result | Evidence |
|---|---|---|
| GPU / ROCm | PASS, FAIL, or NOT RUN | concise observation |
| Python / packages | PASS, FAIL, or NOT RUN | versions or exact error |
| Chat inference | PASS, FAIL, or NOT RUN | model ID and result |
| Embeddings inference | PASS, FAIL, or NOT RUN | model ID and result |
| Aspire / web | PASS, FAIL, or NOT RUN | endpoint and wiring result |

Then give the first failing layer, supporting evidence, the smallest next action, and unresolved uncertainties. Mark actions not taken as `NOT RUN`.

## Sources

See `docs/REFERENCES.md`. Primary upstreams: [vLLM](https://github.com/vllm-project/vllm) (Apache-2.0), [vllm-dotnet-aspire](https://github.com/luisquintanilla/vllm-dotnet-aspire) (MIT), [microsoft/aspire-skills](https://github.com/microsoft/aspire-skills) (MIT), [dotnet/skills](https://github.com/dotnet/skills) (MIT), and [TheRock](https://github.com/ROCm/TheRock) (MIT).
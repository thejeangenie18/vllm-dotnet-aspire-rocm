# Clean ROCm install and vLLM smoke test

Use this guide to validate the Python setup from a fresh checkout before publication. It targets the repository's example `gfx1101` stack: Linux x86-64, Python 3.14 with development headers, `libgomp`, [uv](https://docs.astral.sh/uv/getting-started/installation/), and ROCm 10.2.0. For a different GPU, see the [GPU adaptation guide](GPU_ADAPTATION.md). These tests call the vLLM APIs directly; you do not need to start Aspire.

## 1. Create a fresh checkout and check prerequisites

Start in the source repository root in a Bash terminal without an active Python virtual environment. Pick a new sibling directory; do not reuse an existing test checkout.

```bash
git clone --no-local "$PWD" ../vllm-rocm-clean-test
```

By default the clone contains committed files only. If you are validating a local release candidate whose setup scripts have not yet been committed, run this from the source repository before changing directories:

```bash
set -o pipefail
git diff --binary HEAD -- scripts/check-env.sh scripts/setup-python.sh scripts/start-vllm.sh |
  git -C ../vllm-rocm-clean-test apply --allow-empty
```

Stop if cloning or applying the patch fails. Then run:

```bash
cd ../vllm-rocm-clean-test
git rev-parse --short HEAD
git status --short
test ! -e .venv && python3.14 --version
uv --version
bash scripts/check-env.sh --gfx1101 --venv
ss -ltnp '( sport = :8000 or sport = :8001 )'
amd-smi metric --mem-usage
amd-smi process
```

Confirm `.venv` is absent, `rocminfo` detects `gfx1101`, `/dev/kfd` is accessible, both ports are free, and the GPU and disk have enough free space. You will also need `curl` and `jq` for the API checks. A missing `.venv` is expected at this stage; missing .NET or Aspire tooling does not block this API-only test.

## 2. Install and check Python dependencies

```bash
unset PYTHONHOME PYTHONPATH ROCM_PATH LD_LIBRARY_PATH
UV_NO_CACHE=1 bash scripts/setup-python.sh
```

The installer runs `pip check` and prints its output. [AMD's recipe for ROCm 10.2.0 and vLLM 0.32](https://rocm.docs.amd.com/projects/ai-ecosystem/en/latest/inference/vllm.html?rocm-ver=10.2.0&fam=radeon&gpu=rx-7700-xt&vllm-ver=0.32&i=pip&w=compute&gfx=gfx1101) overrides Triton to `3.8.0+git669b31ac`, although the PyTorch wheel declares `3.9.0+git0a6e13e6.rocm10.2.0`. A standalone `.venv/bin/python -m pip check` is expected to exit nonzero for that exact mismatch. The installer accepts it only if it is the sole dependency error.

**Pass:** the installer exits successfully, reports `vLLM platform: rocm` and `ROCm available: True`, detects at least one GPU, and reports no unexpected dependency errors. The `.venv` in your original checkout is not used.

**Stop on failure.** Save the first error and any `pip check` output. A missing package or any other mismatch is a failure. Do not repair the test environment by hand and count it as a pass; correct the installer and retry in another fresh checkout.

## 3. Smoke-test chat on port 8000

In the fresh checkout, start the chat server in the foreground. The first launch may download model weights.

```bash
bash scripts/start-vllm.sh chat
```

Once it is listening on `127.0.0.1:8000`, run this in a second Bash terminal:

```bash
set -o pipefail
curl --fail-with-body --silent --show-error --max-time 120 \
  http://127.0.0.1:8000/v1/chat/completions \
  -H 'Content-Type: application/json' \
  -d '{"model":"Qwen/Qwen2.5-1.5B-Instruct","messages":[{"role":"user","content":"Reply with the single word READY."}],"temperature":0,"max_tokens":16}' |
  jq -er '.choices[0].message.content | strings | select(test("\\S"))'
```

**Pass:** the command exits successfully and prints a nonempty assistant reply, expected to be `READY`. Press **Ctrl+C** in the server terminal and confirm the port is clear before starting embeddings:

```bash
ss -ltnp 'sport = :8000'
```

## 4. Smoke-test embeddings on port 8001

In the fresh checkout, start the embedding server in the foreground:

```bash
bash scripts/start-vllm.sh embeddings
```

Once it is listening on `127.0.0.1:8001`, run this in the second Bash terminal:

```bash
set -o pipefail
curl --fail-with-body --silent --show-error --max-time 120 \
  http://127.0.0.1:8001/v1/embeddings \
  -H 'Content-Type: application/json' \
  -d '{"model":"Qwen/Qwen3-Embedding-0.6B","input":"Clean-install smoke test."}' |
  jq -e '.data[0].embedding | arrays
    | select(length == 1024 and all(.[]; type == "number" and isfinite))
    | length'
```

**Pass:** the command prints `1024`, verifying the vector contains 1,024 finite numbers. Press **Ctrl+C** in the server terminal and confirm the listener is gone:

```bash
ss -ltnp 'sport = :8001'
```

## Record the result

Record the commit, any local script patch, the GPU target, the package versions reported by setup, the dependency check, and both inference results. Note the attention backend from each server's startup logs if reported. Mark the [clean-install task](../TODO.md) complete only if the untouched installation and both requests pass. Running the models separately does not validate simultaneous GPU fit, Aspire wiring, or browser behavior.

For Aspire wiring and dashboard health, run the GPU-free integration test described in the [contributor checks](../CONTRIBUTIONS.md#checks). That test uses HTTP stubs and does not replace the real inference requests above.

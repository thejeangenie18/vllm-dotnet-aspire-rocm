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

The installer runs `pip check` and prints its output. AMD's ROCm documentation lists the Triton override to `3.8.0+git669b31ac` as a reference for this stack, while the PyTorch wheel declares `3.9.0+git0a6e13e6.rocm10.2.0`; the exact vLLM, Triton, and Flash Attention combination used here is verified locally through scripts/setup-python.sh and scripts/start-vllm.sh rather than confirmed by the dynamic recipe page. A standalone `.venv/bin/python -m pip check` is expected to exit nonzero for that exact mismatch. The installer accepts it only if it is the sole dependency error.

If wheel extraction hits a disk quota, use a fresh checkout and set `TMPDIR`
to a writable directory on a volume with enough free space before retrying.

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

Record the commit, any local script patch, the GPU target, the package versions reported by setup, the dependency check, and both inference results. Note the attention backend from each server's startup logs if reported. Report a clean-install pass only if the untouched installation and both requests pass. Running the models separately does not validate simultaneous GPU fit, Aspire wiring, or browser behavior. Check [known dependency advisories](REFERENCES.md#dependency-security) separately; a successful inference test does not establish package security.

For Aspire wiring and dashboard health, run the GPU-free integration test described in the [contributor checks](../CONTRIBUTIONS.md#checks). That test uses HTTP stubs and does not replace the real inference requests above.

## Rebuilt environment validation (2026-12-22)

An existing `.venv-314` built from the AMD recipe was tested on an RX 7700 XT
(`gfx1101`) with Python 3.14.4. This was an inference check of that environment,
not a fresh run of `scripts/setup-python.sh`.

| Component | Installed version |
|---|---|
| ROCm SDK core and libraries | 10.2.0 |
| PyTorch / torchvision / torchaudio | `2.14.0+rocm10.2.0` / `0.29.0+rocm10.2.0` / `2.11.0.3+rocm10.2.0` |
| vLLM | `0.32.1.dev0+g5df63a720.d20261119.rocm102` |
| Triton | `3.8.0+git669b31ac` |
| Flash Attention | `2.8.3+rocm10.1.0` (installed package metadata) |
| AITER | `0.1.24.post1` |

The package metadata check reported only AMD's documented PyTorch/Triton
conflict. An inventory found no installed distributions whose names begin with
`cuda-`, `nvidia-`, or `flashinfer`; this is not a binary or supply-chain audit.
No packages were installed during validation.

Using the temporary `scripts/start-vllm-314.sh` launcher with cached models and
network downloads disabled, chat returned `READY` and embeddings returned 1,024
finite values. Each server used an 8,192-token context and eager mode; chat used
GPU memory utilization `0.65` and embeddings `0.25`. The servers were run
separately, not concurrently. Logs showed ROCm attention with a Triton fallback
for an embeddings operation, plus a nonfatal optional DLPack JIT warning. The
embeddings server also suggested installing optional `orjson`; it was not
installed or tested. `orjson` 3.13.0 is affected by
[GHSA-x24x-6cph-g679](https://github.com/advisories/GHSA-x24x-6cph-g679) with
no patched release available, so it is intentionally not part of the documented
recipe and should not be installed.

The temporary launcher sets `PYTHONPATH` to
`.venv-314/lib/python3.14/site-packages/_rocm_sdk_core/share/amd_smi`; without
that path vLLM did not detect ROCm in this environment, even though PyTorch
detected the GPU. To repeat the cached, offline tests, start each mode
separately and use the corresponding requests above:

```bash
HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1 bash scripts/start-vllm-314.sh chat
HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1 bash scripts/start-vllm-314.sh embeddings
```

The versions above describe the observed environment, not a portable
`requirements.txt` or a complete dependency lock. Use AMD's matching wheel
indexes and override recipe rather than installing these packages piecemeal.

These results do not validate PDF vision, Aspire wiring, simultaneous model
operation, or a full dependency security audit. Python virtual environments
contain absolute paths: do not rename `.venv-314` over `.venv` without a tested
migration plan and a backup.

Later on 2026-12-22, both models ran concurrently with Aspire and answered
browser chat and Markdown document-search requests. The answer was correct, but
its citation quote did not occur in the document. Citation validation was
added afterward and tested with stubbed models; the live vLLM/Aspire workflow
has not been retested since that change, and PDF citation validation has not
been tested.

## In-place setup-python.sh rehearsal (2026-12-22)

`scripts/setup-python.sh` was run in-place against the existing `.venv` (the
script skips venv creation when `.venv` is present) on `gfx1101` with ROCm 10.2.0:

- `pip check` reported only the AMD-documented PyTorch/Triton override
  (`torch 2.14.0+rocm10.2.0` requires `triton==3.9.0+git0a6e13e6.rocm10.2.0`,
  environment runs `triton==3.8.0+git669b31ac`); no other dependency errors.
- Package verification imports passed: flash_attn 2.8.3, torch 2.14.0+rocm10.2.0,
  torchvision 0.29.0+rocm10.2.0, torchaudio 2.11.0.3+rocm10.2.0, triton 3.8.0,
  vLLM 0.32.1.dev0+g5df63a720.d20261119.
- vLLM platform: `rocm`; ROCm available: True; GPU count: 1.

This run was an in-place rehearsal; see below for the later clean-clone result.

## Clean-clone setup result (2026-12-23)

`scripts/setup-python.sh` passed in an untouched `git clone --no-local` of
`331f86f` on an RX 7700 XT (`gfx1101`), with Python 3.14.10, ROCm 10.2.0,
PyTorch `2.14.0+rocm10.2.0`, and vLLM `0.32.1.dev0+g5df63a720.d20261119`.
The script installed `rocm-sdk-core` through pip automatically, accepted only
the documented Triton `3.8.0+git669b31ac` mismatch, verified all imports, and
detected one ROCm GPU.

An initial attempt passed the pip workaround but hit a disk quota while
extracting the vLLM wheel. The successful run used a new checkout and a
disk-backed `TMPDIR`, with both uv and pip caches disabled. This validates
installation and ROCm detection only; no models were downloaded or served
from that checkout.

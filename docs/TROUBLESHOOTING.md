# Troubleshooting

## vLLM Server Issues

### Server fails to start with "undefined symbol" error

**Symptom:**
```
ImportError: /path/to/flash_attn_2_cuda.so: undefined symbol: _ZN3c104cuda29c10_cuda_check_implementationEiPKcS2_jb
```

**Likely cause:** The Flash Attention wheel was built for a different PyTorch or ROCm version.

**Solution:** Use the AMD RDNA Flash Attention wheel selected by `scripts/setup-python.sh` in a fresh `.venv`, and launch with `scripts/start-vllm.sh` to set the AMD Triton attention flag. Do not substitute a generic or CUDA wheel.

### "Out of memory" on GPU

**Symptom:**
```
RuntimeError: CUDA out of memory
```

**Solutions:**
1. Reduce `--gpu-memory-utilization` below the current value
2. Use a smaller compatible model
3. Reduce `--max-model-len` (try 4096)

### vLLM not detecting GPU

**Check:**
```bash
rocminfo | grep gfx
ls -la /dev/kfd /dev/dri/render*
```

Your user must be in the `render` group:
```bash
sudo usermod -a -G render $USER
# Log out and back in
```

## Aspire Issues

### "aspire run" fails with "No resource with key 'chat'"

**Check:** For host-managed ROCm servers, use the rocm-host flag and verify the configured connection strings:
```bash
aspire run -- --VLLM:Device rocm-host
```

### Aspire can't connect to vLLM endpoints

In `rocm-host` mode, check the **Health** column for `vllm-host-chat` and `vllm-host-embeddings` separately. The web app can start even when one or both are unhealthy. Aspire reports health but does not manage these processes: start the affected server in its own terminal with `bash scripts/start-vllm.sh chat` or `bash scripts/start-vllm.sh embeddings`.

**Probe the affected server.** These are the default URLs:

```bash
curl -fsS --max-time 5 -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8000/health
curl -fsS --max-time 5 -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8001/health
```

Expect HTTP `200`. If you configured a different endpoint, use that base URL instead. `ConnectionStrings__chat` and `ConnectionStrings__embeddings` take precedence over `VLLM:ChatEndpoint` and `VLLM:EmbeddingEndpoint`, respectively. Keep any reverse-proxy path prefix in the probe URL. If the probe returns `401` or `403`, check whether the proxy requires authentication on `/health`: Aspire's probe does not send the inference API key.

If health passes but a request fails, check the served model ID with `/v1/models`, then run the [real chat or embeddings smoke test](CLEAN_INSTALL_SMOKE_TEST.md). Neither dashboard health nor a working web page proves inference works.

### Aspire dashboard doesn't show resources

Ensure you're in the solution directory:
```bash
cd vllm-dotnet-aspire-rocm
aspire run -- --VLLM:Device rocm-host
```

## Python Environment Issues

### `pip check` reports a Triton mismatch

The example ROCm 10.2.0/vLLM 0.32 installer uses the [AMD-documented Triton override](CLEAN_INSTALL_SMOKE_TEST.md#2-install-and-check-python-dependencies). It accepts only the mismatch between PyTorch's declared Triton `3.9.0+git0a6e13e6.rocm10.2.0` and the installed AMD Triton `3.8.0+git669b31ac`. Do not ignore other dependency errors or reinstall PyTorch over the installed vLLM stack to silence the warning.

An existing environment may have additional missing or conflicting packages,
even if chat works. Record the full `.venv/bin/python -m pip check` output and
compare it with AMD's current recipe before planning repairs. Do not mix in
generic PyPI GPU packages or alter a working environment without a backup and
an explicit compatibility plan. See [dependency security](REFERENCES.md#dependency-security).

### "pip install" fails for torch

Ensure you're using Python 3.14:
```bash
python3.14 --version
```

The example vLLM wheel targets Python 3.14; other wheel builds may have different requirements.

### Torch imports but CUDA not available

```bash
.venv/bin/python -c "import torch; print(torch.cuda.is_available())"
```

If false:
- Check ROCm installation: `rocminfo`
- Ensure `/dev/kfd` is readable/writable
- Check user is in `render` group

## .NET Build Issues

### "Could not find SDK 11.0.xxx"

Install .NET 11 SDK: https://dotnet.microsoft.com/download

### Build fails with missing packages

```bash
dotnet restore VllmChat.sln
dotnet build VllmChat.sln --no-restore
```

## Performance Issues

### First query takes a long time

**Expected:** The first query with **Search documents** selected after startup ingests the Markdown and PDF files in `VllmChat.Web/wwwroot/Data/`. Ordinary chat does not trigger document ingestion. Restart the web app after changing the files so it ingests them again.

- Markdown is read directly, then chunked and embedded for search.
- PDFs require an image-capable model to transcribe each rendered page before chunking.

The default text-only chat model cannot transcribe PDF pages. Test a compatible vision model separately.

### Chat is slow (1-2 tokens/second)

**Cause:** Model too large for VRAM, or CPU fallback.

**Check:** The chat server log should show the model loading on GPU.

## Getting Help

1. Run the environment check: `bash scripts/check-env.sh --venv` (add `--gfx1101` only for that target)
2. Check vLLM server logs for errors
3. Check Aspire dashboard for resource health
4. Verify all prerequisites in README

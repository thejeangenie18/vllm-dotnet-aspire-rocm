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

**Check vLLM is running:**
```bash
curl http://127.0.0.1:8000/health
curl http://127.0.0.1:8001/health
```

Both should return an HTTP success status. Health alone does not prove inference works.

**Verify endpoints match:**
```bash
aspire run -- --VLLM:Device rocm-host --VLLM:ChatEndpoint http://127.0.0.1:8000 --VLLM:EmbeddingEndpoint http://127.0.0.1:8001
```

### Aspire dashboard doesn't show resources

Ensure you're in the solution directory:
```bash
cd vllm-dotnet-aspire-rocm
aspire run -- --VLLM:Device rocm-host
```

## Python Environment Issues

### `pip check` reports a Triton mismatch

The example ROCm 10.2.0/vLLM 0.32 installer uses the [AMD-documented Triton override](CLEAN_INSTALL_SMOKE_TEST.md#2-install-and-check-python-dependencies). It accepts only the mismatch between PyTorch's declared Triton `3.9.0+git0a6e13e6.rocm10.2.0` and the installed AMD Triton `3.8.0+git669b31ac`. Do not ignore other dependency errors or reinstall PyTorch over the installed vLLM stack to silence the warning.

### "pip install" fails for torch

Ensure you're using Python 3.14:
```bash
python3.14 --version
```

The example vLLM wheel targets Python 3.14; other wheel builds may have different requirements.

### Torch imports but CUDA not available

```bash
python -c "import torch; print(torch.cuda.is_available())"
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

**Expected:** The first query after startup ingests the Markdown and PDF files in `VllmChat.Web/wwwroot/Data/`. Restart the web app after changing the files so it ingests them again.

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

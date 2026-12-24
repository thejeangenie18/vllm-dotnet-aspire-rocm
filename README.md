# vLLM .NET Aspire Template for AMD ROCm

A template for running AI models on AMD GPUs with .NET Aspire and vLLM. The tested starting point uses a text-only chat model and Markdown documents; PDF transcription requires a compatible vision-language model.

## What This Template Provides

- **Host-managed vLLM**: Run vLLM on your AMD GPU without Docker GPU passthrough
- **Aspire orchestration**: .NET Aspire connects to your vLLM endpoints
- **Document chat**: Place Markdown documents in the data directory; PDF pages require a working vision model
- **Semantic search**: Find relevant passages using embeddings
- **Optional document search**: Select search for a message to ground answers in your documents

## Architecture

```
Aspire AppHost --configures--> Blazor web app
                                 |--requests--> host vLLM chat       :8000
                                 `--requests--> host vLLM embeddings :8001
```

The web app uses:
- **Chat**: Text model by default; a vision-language model is needed for PDF pages
- **Embeddings**: Separate model for semantic search over your documents
- **SQLite**: Local vector store for document chunks

This is a local-development template, not a hardened public service. The web app
does not provide application authentication, and documents in `wwwroot/Data`
are served as static files. Keep the app and model endpoints private unless you
add appropriate authentication, access controls, and network protections.

## Prerequisites

### Hardware

- **AMD GPU** with ROCm support (tested on Radeon RX 7700 XT / gfx1101 with 12 GB VRAM)
- Sufficient RAM for model loading (16 GB+ recommended)

Other GPU architectures require a compatible ROCm/PyTorch/vLLM combination; see [GPU adaptation checklist](docs/GPU_ADAPTATION.md). The gfx1101 wheel selection is an example, not a universal setting.

### Software

1. **Linux** with ROCm drivers installed
   - Tested on Ubuntu 26.04.1 LTS, kernel 7.0.0-56-generic. Other distros may work but haven't been tested.
   - Check: `rocminfo` should show your GPU architecture (e.g., `gfx1101`)
   - ROCm 10.2.0 package combination observed on gfx1101 / RX 7700 XT; confirm current [AMD compatibility guidance](https://rocm.docs.amd.com/en/latest/compatibility/compatibility-matrix.html) for your hardware

2. **Python 3.14** with development headers and `libgomp`, plus [uv](https://docs.astral.sh/uv/getting-started/installation/)
   - Check: `python3.14 --version` and `uv --version`

3. **.NET 11 SDK**
   - Download: https://dotnet.microsoft.com/download
   - Check: `dotnet --list-sdks` should show `11.x`

4. **Aspire CLI 17.0+**
   - Install: https://aspire.dev/get-started/install-cli/
   - Check: `aspire --version`

### Verify Your Setup

Run the environment check:

```bash
bash scripts/check-env.sh --venv
```

This checks:
- .NET SDK and Aspire CLI
- ROCm GPU access (`/dev/kfd`, `rocminfo`)
- Python venv (if present)

## Quick Start

### 1. Get the Template

```bash
git clone https://github.com/thejeangenie18/vllm-dotnet-aspire-rocm.git
cd vllm-dotnet-aspire-rocm
```

### 2. Set Up Python Environment

The setup script targets the example `gfx1101` stack with ROCm 10.2.0 and vLLM 0.32. Run it in a fresh checkout:

```bash
bash scripts/setup-python.sh
```

The script installs packages into `.venv`, runs `pip check`, and verifies ROCm
detection. It automatically uses pip for `rocm-sdk-core==10.2.0` because uv
rejects the wheel's `amdclang++` entry point. A clean-clone setup passed on
`gfx1101`: all verification imports succeeded, vLLM detected one ROCm GPU,
and `pip check` reported only AMD's documented PyTorch/Triton mismatch.
No model inference was run in that fresh environment.
See the [clean-clone result and inference smoke test](docs/CLEAN_INSTALL_SMOKE_TEST.md),
[known dependency advisories](docs/REFERENCES.md#dependency-security), or the
[GPU adaptation guide](docs/GPU_ADAPTATION.md) for a different GPU.

### 3. Start vLLM Servers

**Terminal 1: Chat server** (keep this running)

```bash
bash scripts/start-vllm.sh chat
```

Wait for the server to show `Uvicorn running on http://127.0.0.1:8000`.

**Terminal 2: Embeddings server** (keep this running)

```bash
bash scripts/start-vllm.sh embeddings
```

The launch script uses the venv's ROCm SDK for AMD SMI and makes the AMD Triton Flash Attention backend available where supported; vLLM selects the backend. First launch may download model weights. On a tight VRAM budget, use the smoke test to run each model separately before trying both at once. Both default servers ran concurrently on one 12 GB gfx1101 system, but remaining VRAM was low; this does not guarantee fit on other systems.

### 4. Verify vLLM is Ready

**Terminal 3:**

```bash
# Check chat server
curl http://127.0.0.1:8000/v1/models

# Check embeddings server
curl http://127.0.0.1:8001/v1/models
```

Both should return JSON with your model IDs.

### 5. Run the Aspire App

**Terminal 3 (continued):**

```bash
dotnet restore VllmChat.sln
aspire run -- --VLLM:Device rocm-host
```

Open the Aspire dashboard URL shown in the terminal and click the `aichatweb-app` endpoint. In `rocm-host` mode, the `vllm-host-chat` and `vllm-host-embeddings` resources show health independently. Aspire does not start either server or delay web startup when one is unavailable. A healthy status does not verify inference.

### 6. Chat with Your Documents

1. Place Markdown files in `VllmChat.Web/wwwroot/Data/`
2. Open the chat app in your browser
3. Select **Search documents** and ask a question about your documents

Search is off by default and resets after each message; ordinary chat does not search documents. The first document search after startup can take longer while documents are ingested and embedded. Restart the web app after adding or editing documents; a successful ingestion is cached for the life of the process. PDF ingestion additionally renders pages as images and requires a working vision model; it does not work with the default text-only chat model. This directory is served as static web content: do not place sensitive documents there on an exposed application.

For each citation, the app checks that the filename matches a result retrieved
for that response and that the nonempty quote occurs in the same retrieved
text, with an exact, case-sensitive match. Unverified citations are omitted and
a warning is shown. This check does not establish that the answer is correct,
that the quote supports it, or that extracted text matches the original
document. Inspect the source before relying on an answer.

## Testing

- [Clean ROCm install and inference](docs/CLEAN_INSTALL_SMOKE_TEST.md): real chat and embeddings requests, tested one server at a time.
- **AppHost integration test:** `dotnet test tests/VllmChat.AppHost.Tests` verifies connection-string overrides, independent dashboard health, and web startup with one stubbed model API unavailable. No GPU or container runtime is required.
- [Blazor browser smoke test](tests/blazor-smoke/README.md): published app, Markdown retrieval, and citation navigation in Chromium with stubbed model APIs; no GPU required.
- [Accessibility checklist](docs/ACCESSIBILITY.md): manual keyboard, screen-reader, and viewer checks. WCAG conformance has not been verified.

Concurrent vLLM servers and Aspire document chat were tested before citation
validation was added. Since that change, the browser tests have used stubbed
models and Markdown only; live vLLM/Aspire has not been retested, and PDF
citation validation has not been tested.

## Azure Publishing

`aspire deploy` targets Azure Container Apps, not your local AMD GPU. In publish
mode the AppHost uses containerized vLLM even if `VLLM:Device=rocm-host` is set.
Chat defaults to the NVIDIA A100 serverless workload profile
(`Consumption-GPU-NC24-A100`); embeddings run on CPU. Before deploying, check
GPU availability, quota, and pricing for your Azure region and subscription.
Use `VLLM:AcaGpuProfile` to select the supported T4 alternative
(`Consumption-GPU-NC8as-T4`) if your chat model fits. Review ingress and add
authentication before exposing the web app.

## Configuration

### Model Selection

Starting budgets when chat and embeddings share one GPU:

| VRAM | Chat Model | Chat Utilization | Embeddings Utilization | Notes |
|------|------------|------------------|------------------------|-------|
| 12 GB | `Qwen/Qwen2.5-1.5B-Instruct` | 0.65 | 0.25 | Tested together on one gfx1101 system |
| 16 GB | `Qwen/Qwen2.5-3B-Instruct` | 0.65 | 0.25 | Untested starting point |
| 24 GB | `Qwen/Qwen2.5-7B-Instruct` | 0.65 | 0.25 | Untested; may need a shorter context or a quantized model |

These `--gpu-memory-utilization` targets leave 10% of VRAM unbudgeted on paper,
not guaranteed free. Both servers also need room for model weights, KV cache,
runtime overhead, and other GPU activity. Validate each server separately, then
run inference against both together. If they cannot coexist, shorten the chat
context, try a smaller or compatible quantized chat model, or run them separately.

**Note:** A Qwen3-VL configuration requested 256 GiB during testing on this stack. Vision support and other GPU/model combinations have not been established by that observation.

### Environment Variables

Set these as command-line configuration or environment variables before running `aspire run` (use `__` in environment variable names, e.g. `VLLM__Device`):

| Variable | Default | Description |
|----------|---------|-------------|
| `VLLM:Device` | `cpu` | Set to `rocm-host` for host-managed vLLM |
| `VLLM:ChatEndpoint` | `http://127.0.0.1:8000` | Chat server URL |
| `VLLM:EmbeddingEndpoint` | `http://127.0.0.1:8001` | Embeddings server URL |
| `VLLM:ChatModel` | `Qwen/Qwen2.5-1.5B-Instruct` in `rocm-host` mode | Hugging Face model ID; container modes default to Qwen3-VL. One Qwen3-VL configuration failed on the tested ROCm stack. |
| `VLLM:EmbeddingModel` | `Qwen/Qwen3-Embedding-0.6B` | Must match vector dimensions |
| `VLLM:MaxModelLength` | `16384` | Container chat context limit; host mode uses the server's own launch arguments |

Example with a custom chat endpoint:

```bash
aspire run -- \
    --VLLM:Device rocm-host \
    --VLLM:ChatEndpoint http://127.0.0.1:9000 \
    --VLLM:ChatModel Qwen/Qwen2.5-3B-Instruct
```

For a full override, set `ConnectionStrings__chat` or `ConnectionStrings__embeddings` on the AppHost. Each replaces the connection string built from the corresponding `VLLM` endpoint and model settings. The web app receives that string, and the dashboard probes its `Endpoint`. Use `Endpoint=<server-base-url>;Model=<served-model-id>`, with an absolute HTTP(S) base URL (no `/v1` suffix, URL credentials, query, or fragment). If authentication is required for inference, supply `Key` separately from the URL via a secret configuration source. The dashboard probe sends no API key.

In `rocm-host` mode these settings do not reconfigure the external vLLM
processes. Launch the matching models with the desired server arguments
separately. Changing the embedding model also requires a vector-store migration;
see [model selection](docs/MODELS.md#changing-embedding-models).

## Troubleshooting

### vLLM server won't start

**Check ROCm access:**
```bash
rocminfo | grep gfx
ls -la /dev/kfd /dev/dri/render*
```

Your user needs access to the `render` group:
```bash
sudo usermod -a -G render $USER
# Log out and back in
```

**Check Python environment:**
```bash
.venv/bin/python -c "import torch; print(f'ROCm available: {torch.cuda.is_available()}')"
```

### "Out of memory" errors

Reduce `--gpu-memory-utilization` or use a smaller model:
- Try `0.55` instead of `0.65`, leaving enough memory for both servers
- Use `Qwen/Qwen2.5-1.5B-Instruct` instead of larger models

### Aspire can't connect to vLLM

Check the failing dashboard resource, then follow the [Aspire troubleshooting steps](docs/TROUBLESHOOTING.md#aspire-cant-connect-to-vllm-endpoints) to verify its effective endpoint and distinguish a failed health probe from an inference failure.

### PDF ingestion is slow

PDF transcription requires a compatible vision model and can be slow. The default ROCm chat model cannot process page images.

## Project Structure

```
vllm-dotnet-aspire-rocm/
├── VllmChat.AppHost/          # Aspire orchestration
│   ├── AppHost.cs             # ROCm-host wiring
│   └── appsettings.json
├── VllmChat.Web/              # Blazor chat app
│   ├── Components/
│   │   └── Pages/Chat/        # Chat UI
│   ├── Services/
│   │   ├── Ingestion/         # Document processing
│   │   └── SemanticSearch.cs  # Vector search
│   └── wwwroot/Data/          # Place documents here
├── VllmChat.ServiceDefaults/  # Health checks, telemetry
├── scripts/
│   ├── check-env.sh           # Environment verification
│   ├── setup-python.sh        # Python venv setup for ROCm vLLM
│   ├── start-vllm.sh          # Start chat or embeddings vLLM server
│   ├── stop-vllm.sh           # Stop servers (foreground Ctrl+C)
│   └── verify-setup.sh        # Prerequisite and endpoint health check
└── VllmChat.sln
```

## What This Changes from Upstream

This template adapts [Luis Quintanilla's vllm-dotnet-aspire](https://github.com/luisquintanilla/vllm-dotnet-aspire) for AMD ROCm:

1. **Adds `rocm-host` device mode**: Connects to host-managed vLLM instead of Docker containers
2. **ROCm-specific setup**: Python environment, PyTorch ROCm wheels, GPU access
3. **12 GB VRAM defaults**: Smaller models and tuned memory utilization
4. **Environment check script**: Verifies ROCm, GPU access, and dependencies

See [references and third-party licenses](docs/REFERENCES.md) for attribution and bundled assets.

## Contributing

See [CONTRIBUTIONS.md](CONTRIBUTIONS.md) and [AI_CONTRIBUTIONS.md](AI_CONTRIBUTIONS.md).   
Do not commit credentials, model weights, local documents, or private logs.

## License

MIT License; the existing [LICENSE](LICENSE) retains the upstream copyright of Luis Quintanilla. Third-party components retain their own copyrights and license terms; see [references](docs/REFERENCES.md). Model weights have separate licenses and are not included.

---
name: aspire-vllm-guide
description: >-
  Configure and troubleshoot .NET Aspire integration with host-managed ROCm vLLM,
  including AppHost resources, chat/embeddings connection strings, Blazor chat,
  tool calling, document extraction, model swaps, and local inference best practices.
  Use for LLM app assistance beyond basic Python/server setup.
license: MIT
metadata:
  sources: docs/REFERENCES.md
---

# Aspire + vLLM Integration Guide

Keep the ownership boundary clear: in `rocm-host` mode, the user or scripts manage vLLM; Aspire orchestrates the .NET application and injects connection information.

## Inspect before editing

Read `VllmChat.AppHost/AppHost.cs`, `VllmChat.Web/Program.cs`, `VllmChat.Web/Services/IngestedChunk.cs`, and the active launch settings. Check the actual model IDs and endpoints rather than relying on documentation. For general Aspire lifecycle operations, follow [microsoft/aspire-skills](https://github.com/microsoft/aspire-skills) (MIT) conventions and do not stop unrelated AppHosts.

## Host-managed wiring

Use `rocm-host` for a host Python environment without Docker GPU passthrough. The AppHost should create separate chat and embeddings connection strings and pass them by reference to the web project. Defaults in this template are loopback ports 8000 and 8001; confirm them before overriding.

The `vllm-host-chat` and `vllm-host-embeddings` dashboard resources probe `/health` independently using the effective connection strings, including overrides. These checks do not start vLLM, gate web startup, or verify inference. Use the [GPU-free AppHost integration test](../../../CONTRIBUTIONS.md#checks) for wiring changes.

The web app consumes:

- `AddVLLMClient("chat").AddChatClient()` for `IChatClient`
- `AddOpenAIClient("embeddings").AddEmbeddingGenerator()` for embeddings
- the chat client for vision-language document extraction

Preserve Aspire service discovery, health checks, and OpenTelemetry. Do not replace connection strings with scattered hard-coded URIs in Razor components.

## Model changes

1. Use `vllm-model-fit` and confirm required capabilities.
2. Change the model ID consistently in server launch arguments and AppHost configuration.
3. Match the tool-call parser to actual model/server support; Hermes is not universally correct.
4. When changing embedding models, update `VectorDimensions` and plan a vector-store rebuild with approval. Never silently delete an existing database.
5. When enabling PDF extraction, test actual image inference. Text-only chat fallbacks support Markdown ingestion but cannot transcribe PDF page images through this pipeline.

## Diagnose by boundary

| Symptom | Check first |
|---|---|
| Web returns 200 but chat fails | chat connection string, server model ID, real inference, Blazor server logs |
| 404 from `/api/chat` | this is a Blazor Server UI; do not invent a REST endpoint |
| Wrong model appears | `/v1/models` response versus both AppHost and launch script |
| Embeddings dimension error | model output dimensions versus `IngestedChunk.VectorDimensions` and existing store |
| PDF fails while Markdown works | vision capability, PDF rendering client, image request support |
| Aspire starts no model server | expected in `rocm-host`; start host-managed servers separately |
| Container GPU failure | host mode avoids Docker GPU passthrough; container runtime is a separate path |

## Best practices

- Bind local servers to loopback unless external exposure is explicitly required and secured.
- Keep secrets in user secrets/environment configuration, never source control or logs.
- Use bounded inference tests and finite timeouts.
- Preserve WCAG 2.2 AA behavior when changing chat UI; see `docs/ACCESSIBILITY.md`.
- Verify code API details against current library documentation before introducing new Aspire, Microsoft.Extensions.AI, or document-extraction APIs.
- Describe code and configuration fixes, validation, and limitations in the contribution or handoff.

## Completion

Report the exact wiring or diagnosis, checks performed, and remaining limitations. A root-page HTTP 200 is not proof of chat inference. Distinguish host-managed inference from containerized vLLM and Azure deployment paths.

## Sources

Architecture: [vllm-dotnet-aspire](https://github.com/luisquintanilla/vllm-dotnet-aspire) (MIT). Aspire practices: [microsoft/aspire-skills](https://github.com/microsoft/aspire-skills) (MIT). .NET/Blazor practices: [dotnet/skills](https://github.com/dotnet/skills) (MIT). Serving API: [vLLM](https://github.com/vllm-project/vllm) (Apache-2.0). See `docs/REFERENCES.md`.
# TODO

## Completed
- [x] Extract vllm-dotnet-aspire template for AMD ROCm
- [x] Fix AppHost.cs for rocm-host mode (text-only model workaround)
- [x] Fix setup-python.sh (uv support, pip command selection)
- [x] Create setup guide and documentation
- [x] Verify GPU inference (chat + embeddings)
- [x] Verify web app responds (HTTP 200)
- [x] Verify AppHost wiring (connection strings)
- [x] Show separate vLLM health in the Aspire dashboard for `rocm-host` and cover connection overrides and ungated startup with a GPU-free AppHost integration test.
- [x] Clean-copy test (build and run)
- [x] No private paths in source
- [x] Create project agents: rocm-vllm-assistant, rocm-vllm-model-advisor
- [x] Create project skills: rocm-vllm-doctor, rocm-vllm-setup, vllm-model-fit, aspire-vllm-guide
- [x] Build deterministic VRAM estimator (model_fit.py) with 13 passing unit tests
- [x] Create upstream citations/licenses document (docs/REFERENCES.md)
- [x] Align scripts/start-vllm.sh with verified working arguments
- [x] Update .gitignore to track .claude/agents and .claude/skills

## Pending
- [x] Commit current changes for the template publication PR.
- [x] Bump .NET package dependencies (C025): Aspire.Hosting.* 17.0.2, test SDK 18.13.0, xunit runner 4.0.2, PDFtoImage 6.0.0, tokenizers 3.0.0
- [ ] Create pull request for template publication
- [x] Add a [Playwright smoke test](tests/blazor-smoke/README.md) for Blazor chat, Markdown retrieval, and opening a citation.
- [x] Verify Markdown document retrieval and a citation through the Blazor UI
- [ ] Resume the manual [WCAG 2.2 AA audit](docs/ACCESSIBILITY.md) on 2026-12-14. Start with Firefox/Orca: verify that "Response complete" is announced while focus stays in the composer, then check whether Orca can read the reply. Record the two results separately before continuing with document viewers and responsive states.
- [ ] Verify automatic tool calling separately; Qwen2.5-1.5B did not select a tool in the direct tests
- [ ] Validate agent/skill frontmatter schemas

## Technical debt

- [x] **High: Add a no-GPU pull-request check.** Build the solution and run AppHost, model-fit, shell syntax, and Chromium checks.
- [x] **High: Cover chat failure and cancellation.** Verify that a model error is surfaced and that replacing a reply or starting a new chat cancels the in-flight response.
- [ ] **Medium: Make document refresh explicit.** `SemanticSearch` caches successful ingestion until restart. Define a refresh path and test adding, editing, and removing documents; include a plan for rebuilding vectors when the embedding model changes.
- [ ] **Medium: Find a wheel set with no dependency conflict.** The installer accepts one exact AMD-documented PyTorch/Triton mismatch. Remove that exception only after replacement wheels pass an unqualified `pip check` and both ROCm inference smoke tests.

## Deferred

- [ ] Revisit Qwen3-VL-2B-Instruct on ROCm after an upstream fix for the observed memory allocation issue. Keep the text-only default.

## Completed (2026-12-13)
- [x] Fix static typing: test helper return type (accepted as non-blocking), unused Any import verified already removed
- [x] Address minor CLI issue: explicit --kv-dtype with model-dir now skips unnecessary config_weight_dtype call
- [x] Update stale Qwen3-VL/0.15 examples in README.md and docs/MODELS.md to reflect text-only working models
- [x] Restore missing upstream web assets and serve framework assets in local Aspire runs
- [x] Pass the [clean-install smoke test](docs/CLEAN_INSTALL_SMOKE_TEST.md) on `gfx1101` with ROCm 10.2.0 and the AMD Triton override: one ROCm GPU detected, no other dependency errors, chat returned `READY`, and embeddings returned 1,024 finite values. Tested the servers separately.

## Notes
- Template is functional with text-only chat model (Qwen2.5-1.5B-Instruct)
- The tested Qwen3-VL configuration requested 256 GiB; vision support on the example stack remains unverified.
- Both models passed the clean-install test individually on a 12 GB GPU. The test did not verify concurrent operation at the default memory settings.
- ROCm 10.2.0 with vLLM 0.32.1.dev0+g5df63a720.d20261119.rocm102 verified working

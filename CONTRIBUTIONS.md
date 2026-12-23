# Contributing

Issues and pull requests are welcome. Explain the problem and intended behavior before making a large change. Do not include private documents, credentials, model weights, personal paths, or logs containing sensitive data.

1. Fork the repository, create a branch, and make focused changes.
2. Follow the existing patterns and retain upstream copyright and license notices. Submit only material you have the right to contribute under the project's license.
3. Run the relevant checks below and include results, failures, and skipped checks in the PR. For ROCm changes include GPU model and gfx target, OS, Python, driver/ROCm, PyTorch, vLLM and model versions.
4. Update affected setup instructions, compatibility claims, and [references](docs/REFERENCES.md). Describe any breaking changes and how to reproduce the result.
5. For AI-assisted work, follow [AI_CONTRIBUTIONS.md](AI_CONTRIBUTIONS.md) and disclose assistance in the PR.

Before publishing, review tracked and staged files as well as history for private
content. `.gitignore` only prevents new untracked files from being added; it
does not remove files already tracked or erase prior commits. In particular,
local documents in `wwwroot/Data`, credentials, model weights, databases, and
test artifacts must not be published inadvertently.

## Checks

The [No-GPU checks workflow](.github/workflows/no-gpu.yml) runs the solution build, AppHost tests, model-fit unit tests, shell syntax checks, and Chromium smoke tests on pull requests. GPU inference and the manual accessibility audit run separately.

From the repository root, with the required SDK and restored dependencies:

```bash
dotnet build VllmChat.sln --no-restore
dotnet list VllmChat.sln package --vulnerable --include-transitive --no-restore
python3 -m unittest discover -s .claude/skills/vllm-model-fit/tests -v
for script in scripts/*.sh; do bash -n "$script" || exit 1; done
bash scripts/check-env.sh --venv
bash scripts/verify-setup.sh
```

Run `dotnet restore VllmChat.sln` first if restore assets are missing. The environment and verification scripts report prerequisites and endpoint health; they do not prove inference. For changes affecting inference, also test real chat, embeddings and, when applicable, PDF image ingestion on a compatible GPU. Do not start or stop another user's services or delete an existing vector store.

For changes to `rocm-host` AppHost wiring or resource health, run `dotnet test tests/VllmChat.AppHost.Tests`. The test starts the AppHost and web app with loopback HTTP stubs. It checks connection-string precedence, separate chat and embeddings health, and web startup when embeddings returns HTTP `503`. No live vLLM server, GPU, or container runtime is required.

For chat UI, static assets, Markdown ingestion, or citation changes, run the [Playwright smoke test](tests/blazor-smoke/README.md). For accessibility changes, also use the [manual checklist](docs/ACCESSIBILITY.md); a Chromium smoke-test pass does not cover screen-reader behavior.

Review [dependency security](docs/REFERENCES.md#dependency-security) and audit
vendored browser assets separately: the test project's npm audit does not scan
the files copied into `wwwroot/lib`.

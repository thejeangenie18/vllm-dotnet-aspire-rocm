# Upstream References and Licenses

The project and its agents and skills use these upstream projects as references. License identifiers describe the upstream repository license, not the license of any model weights.

| Project | Repository | License | Used for |
|---|---|---|---|
| vllm-dotnet-aspire | [luisquintanilla/vllm-dotnet-aspire](https://github.com/luisquintanilla/vllm-dotnet-aspire) | MIT | Aspire resource wiring, OpenAI-compatible chat/embeddings, and document extraction architecture |
| vLLM | [vllm-project/vllm](https://github.com/vllm-project/vllm) | Apache-2.0 | Serving flags, OpenAI-compatible API, ROCm installation, and memory troubleshooting |
| Aspire | [microsoft/aspire](https://github.com/microsoft/aspire) | MIT | External service resources, dashboard health checks, and AppHost integration testing |
| Aspire Community Toolkit | [CommunityToolkit/Aspire](https://github.com/CommunityToolkit/Aspire) | MIT | vLLM hosting and chat client packages, plus examples of testing resource references and health |
| Aspire skills | [microsoft/aspire-skills](https://github.com/microsoft/aspire-skills) | MIT | Aspire lifecycle, diagnostics, and orchestration skill conventions |
| .NET agent skills | [dotnet/skills](https://github.com/dotnet/skills) | MIT | .NET diagnostics, Blazor, testing, and agent/skill authoring conventions |
| TheRock | [ROCm/TheRock](https://github.com/ROCm/TheRock) | MIT | ROCm build architecture, supported GPU checks, and advanced compiler/runtime escalation |
| FlashInfer+ROCm | [AMD-Ecosystem/flashinfer](https://github.com/AMD-Ecosystem/flashinfer) | Apache-2.0 | Reference for AMD's FlashInfer port; not used in the tested gfx1101 setup |

These projects retain their respective copyrights and license terms. The project includes code adapted from upstream and bundled third-party browser libraries. No model weights are bundled.

## Bundled browser libraries

| Library | Copyright | License and bundled notice |
|---|---|---|
| [DOMPurify 3.5.0](https://github.com/cure53/DOMPurify) | Cure53 and contributors | Apache-2.0 or MPL-2.0; [upstream license](https://github.com/cure53/DOMPurify/blob/3.5.0/LICENSE) |
| [marked 15.0.6](https://github.com/markedjs/marked) | MarkedJS and Christopher Jeffrey | MIT and additional Markdown notice; [license](../VllmChat.Web/wwwroot/lib/marked/LICENSE.md) |
| [PDF.js 4.10.38](https://github.com/mozilla/pdf.js) | Mozilla Foundation and contributors | Apache-2.0; [license](../VllmChat.Web/wwwroot/lib/pdfjs-dist/LICENSE) |
| [Tailwind CSS 4.0.3](https://github.com/tailwindlabs/tailwindcss) | Tailwind Labs, Inc. | MIT; [license](../VllmChat.Web/wwwroot/lib/tailwindcss/LICENSE) |

DOMPurify's Apache-2.0 license text is included with [PDF.js](../VllmChat.Web/wwwroot/lib/pdfjs-dist/LICENSE); its source file retains the upstream copyright notice and dual-license header. See the upstream license for the alternative MPL-2.0 terms.

## Model and package licenses

Model licenses and acceptable-use terms are separate from these software licenses. Before recommending redistribution or commercial use, open the model's Hugging Face model page and verify its current license and any usage restrictions. Do not infer a model's license from vLLM's Apache-2.0 license.

Likewise, consult AMD's current ROCm package documentation for the supported combination of GPU architecture, operating system, Python, ROCm, PyTorch, and vLLM. The local observations recorded in the skills are starting points, not a universal compatibility guarantee.

## Dependency security

An audit on 2026-12-22 found the following issues; advisory databases and
available versions can change:

- The AppHost explicitly references `YamlDotNet` 18.1.2 to address
  [GHSA-r5w3-c3gf-w53h](https://github.com/advisories/GHSA-r5w3-c3gf-w53h).
  Check whether this override is still needed when updating Aspire.
- Bundled DOMPurify was 3.4.13, affected by
  [GHSA-hrxw-jjj6-2g2j](https://github.com/advisories/GHSA-hrxw-jjj6-2g2j).
  Updated to DOMPurify 3.5.0 (the fixed release). The specific configuration
  required by that advisory was not observed in the Markdown viewer.
- `orjson` 3.13.0 is affected by
  [GHSA-x24x-6cph-g679](https://github.com/advisories/GHSA-x24x-6cph-g679),
  for which no patched release is available. `orjson` is not a declared
  dependency of this template (it is not installed by `scripts/setup-python.sh`);
  it appeared only as residue in a manually repaired local environment and as an
  optional, unused suggestion from the vLLM embeddings server. It is
  intentionally not installed, and users should not install it until a patched
  release exists.

Review current advisories and the complete dependency graph before deployment.
Do not upgrade the ROCm Python stack piecemeal: check the
[AMD vLLM recipe](https://rocm.docs.amd.com/projects/ai-ecosystem/en/latest/inference/vllm.html?rocm-ver=10.2.0&fam=radeon&gpu=rx-7700-xt&vllm-ver=0.32&i=pip&gfx=gfx1101&w=compute),
wheel compatibility, and inference together in a separate environment.
The inspected FlashInfer+ROCm checkout documents support for gfx942 and gfx950
with a specific ROCm 10.1 toolchain, not the tested gfx1101/ROCm 10.2 stack.
It was not installed or tested here.

## Source freshness

Local reference checkouts can change independently of this template. When an upstream flag, default, supported-version matrix, or API contract matters, verify it against the current upstream repository and state what was checked. If current documentation is unavailable, say so rather than presenting a remembered default as authoritative.
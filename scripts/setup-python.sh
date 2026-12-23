#!/usr/bin/env bash
# Setup Python environment for vLLM on AMD ROCm
# Run from the repository root: bash scripts/setup-python.sh

set -euo pipefail

echo "=== vLLM ROCm Python Setup ==="

if ! command -v python3.14 >/dev/null 2>&1; then
    echo "Error: python3.14 not found"
    echo "Install Python 3.14 with development headers:"
    echo "  Ubuntu: sudo apt install python3.14 python3.14-dev libgomp1"
    exit 1
fi

if ! command -v uv >/dev/null 2>&1; then
    echo "Error: uv is required to resolve the AMD vLLM dependencies with the Triton override." >&2
    echo "Install uv: https://docs.astral.sh/uv/getting-started/installation/" >&2
    exit 1
fi

if [[ ! -d ".venv" ]]; then
    echo "Creating virtual environment..."
    uv venv --python python3.14 .venv
else
    echo "Virtual environment already exists"
fi

unset ROCM_PATH LD_LIBRARY_PATH

rocm_index=https://stable.repo.amd.com/rocm/whl-next/
vllm_index=https://rocm.frameworks.amd.com/whl-multi-arch/vllm/
torch_wheels=(
    "torch[device-gfx1101]==2.14.0+rocm10.2.0"
    "torchvision[device-gfx1101]==0.29.0+rocm10.2.0"
    "torchaudio==2.11.0.3+rocm10.2.0"
)
triton_version=3.8.0+git669b31ac
vllm_wheel="${vllm_index}vllm/vllm-0.32.1.dev0%2Bg5df63a720.d20261119.rocm102-cp314-cp314-linux_x86_64.whl"
flash_attn_wheel=https://rocm.frameworks.amd.com/whl-multi-arch/vllm-rdna/flash-attn/flash_attn-2.8.3-py3-none-any.whl

uv pip install --python .venv/bin/python pip

# rocm-sdk-core==10.2.0 ships an invalid amdclang++ console_scripts entry point
# that uv rejects. pip accepts the same wheel. Install it via pip first so uv's
# dependency resolution (torch -> rocm -> rocm-sdk-core) does not fail on it.
if ! .venv/bin/python -m pip show rocm-sdk-core >/dev/null 2>&1; then
    echo "Installing rocm-sdk-core via pip (uv rejects its amdclang++ entry point)..."
    .venv/bin/python -m pip install --index-url "$rocm_index" "rocm-sdk-core==10.2.0"
fi

echo "Installing PyTorch for ROCm 10.2.0 / gfx1101..."
uv pip install --python .venv/bin/python --default-index "$rocm_index" "${torch_wheels[@]}"

# AMD documents this override for ROCm 10.2.0 with vLLM 0.32.
echo "Installing vLLM and dependencies with AMD Triton $triton_version..."
# AMD's vLLM index can return 403 for names it does not carry. Fall back to
# PyPI for those, without exposing this resolve to the separate PyTorch index.
uv --config-file <(printf '%s\n' '[[index]]' 'name = "amd-vllm"' \
    "url = \"$vllm_index\"" 'ignore-error-codes = [403]') \
    pip install --python .venv/bin/python \
    --overrides - "${torch_wheels[@]}" "$flash_attn_wheel" "amd-aiter==0.1.24.post1" "$vllm_wheel" <<EOF
triton==$triton_version
EOF

echo ""
echo "=== Verification ==="
expected_conflict="torch 2.14.0+rocm10.2.0 has requirement triton==3.9.0+git0a6e13e6.rocm10.2.0, but you have triton $triton_version."
if pip_check_output=$(.venv/bin/python -m pip check 2>&1); then
    printf '%s\n' "$pip_check_output"
else
    printf '%s\n' "$pip_check_output" >&2
    if [[ "$pip_check_output" != "$expected_conflict" ]]; then
        echo "Error: pip check reported an unexpected dependency problem." >&2
        exit 1
    fi
    echo "Expected dependency warning: AMD's documented PyTorch/Triton override."
fi

site_packages=$(.venv/bin/python -c 'import sysconfig; print(sysconfig.get_path("purelib"))')
export PYTHONPATH="$site_packages/_rocm_sdk_core/share/amd_smi"
export FLASH_ATTENTION_TRITON_AMD_ENABLE=TRUE
.venv/bin/python - <<'PY'
import flash_attn
import torch
import torchaudio
import torchvision
import triton
import vllm
from vllm.platforms import current_platform

print(f"PyTorch: {torch.__version__}")
print(f"torchvision: {torchvision.__version__}")
print(f"torchaudio: {torchaudio.__version__}")
print(f"Triton: {triton.__version__}")
print(f"Flash Attention: {flash_attn.__version__}")
print(f"vLLM: {vllm.__version__}")
print(f"vLLM platform: {current_platform.device_name}")
print(f"ROCm available: {torch.cuda.is_available()}")
print(f"GPU count: {torch.cuda.device_count()}")
if not (current_platform.is_rocm() and torch.cuda.is_available() and torch.cuda.device_count()):
    raise SystemExit("Error: vLLM and PyTorch must detect a ROCm GPU.")
PY

echo ""
echo "=== Setup Complete ==="
echo "Activate the environment with: source .venv/bin/activate"
echo "Then start vLLM servers with: bash scripts/start-vllm.sh"

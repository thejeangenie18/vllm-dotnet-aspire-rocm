#!/usr/bin/env bash
# Check prerequisites and endpoint health; this is not an inference test.
# Run from repository root: bash scripts/verify-setup.sh

set -euo pipefail

echo "=== vLLM Aspire ROCm Setup Verification ==="
echo ""

# 1. Check .NET and Aspire
echo "1. Checking .NET and Aspire..."
dotnet --list-sdks | grep -q '^11\.' && echo "   ✓ .NET 11 SDK found" || { echo "   ✗ .NET 11 SDK not found"; exit 1; }
aspire --version >/dev/null 2>&1 && echo "   ✓ Aspire CLI found" || { echo "   ✗ Aspire CLI not found"; exit 1; }

# 2. Check ROCm
echo "2. Checking ROCm..."
[[ -r /dev/kfd && -w /dev/kfd ]] && echo "   ✓ /dev/kfd accessible" || { echo "   ✗ /dev/kfd not accessible"; exit 1; }
ls /dev/dri/renderD* >/dev/null 2>&1 && echo "   ✓ DRI render nodes present" || { echo "   ✗ No DRI render nodes"; exit 1; }
ROC="${ROC_PATH:-$(command -v rocminfo 2>/dev/null || echo "/opt/rocm/bin/rocminfo")}"
if ROCM_OUTPUT="$("$ROC" 2>&1)"; then
    if grep -q 'gfx' <<<"$ROCM_OUTPUT"; then
        echo "   ✓ GPU detected by rocminfo"
    else
        echo "   ✗ GPU not detected by rocminfo"
        exit 1
    fi
else
    echo "   ✗ rocminfo failed"
    echo "$ROCM_OUTPUT"
    exit 1
fi

# 3. Build solution
echo "3. Building solution..."
dotnet build VllmChat.sln --no-restore || { echo "   ✗ Build failed"; exit 1; }
echo "   ✓ Build successful"

# 4. Check Python environment (if present)
echo "4. Checking Python environment..."
if [[ -d ".venv" ]] && [[ -x ".venv/bin/python" ]]; then
    echo "   ✓ Virtual environment found"
    if .venv/bin/python -c "import torch, vllm" 2>/dev/null; then
        echo "   ✓ PyTorch and vLLM importable"
    else
        echo "   ⚠ PyTorch/vLLM not importable (run scripts/setup-python.sh)"
    fi
else
    echo "   ⚠ Virtual environment not found (run scripts/setup-python.sh)"
fi

# 5. Check vLLM servers (if running)
echo "5. Checking vLLM servers..."
if curl -fsS --max-time 5 http://127.0.0.1:8000/health >/dev/null 2>&1; then
    echo "   ✓ Chat server responding"
else
    echo "   ⚠ Chat server not running (start with scripts/start-vllm.sh chat)"
fi
if curl -fsS --max-time 5 http://127.0.0.1:8001/health >/dev/null 2>&1; then
    echo "   ✓ Embeddings server responding"
else
    echo "   ⚠ Embeddings server not running (start with scripts/start-vllm.sh embeddings)"
fi

echo ""
echo "=== Verification Complete ==="
echo "Health checks do not verify chat, embeddings, or document ingestion."
echo ""
echo "Next steps:"
echo "  1. Start vLLM servers:"
echo "     Terminal 1: bash scripts/start-vllm.sh chat"
echo "     Terminal 2: bash scripts/start-vllm.sh embeddings"
echo "  2. Run Aspire:"
echo "     aspire run -- --VLLM:Device rocm-host"
echo "  3. Open the aichatweb-app endpoint from the Aspire dashboard"

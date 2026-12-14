#!/usr/bin/env bash
set -euo pipefail

REQUIRE_GFX1101=false
CHECK_PYTHON_VENV=false
for arg in "$@"; do
  case "$arg" in
    --gfx1101) REQUIRE_GFX1101=true ;;
    --venv) CHECK_PYTHON_VENV=true ;;
  esac
done

PASS=0
WARN=0
FAIL=0

pass() { echo "[PASS] $*"; PASS=$((PASS + 1)); }
warn() { echo "[WARN] $*"; WARN=$((WARN + 1)); }
fail() { echo "[FAIL] $*"; FAIL=$((FAIL + 1)); }

echo "=== vllm-dotnet-aspire Environment Check ==="

# 1. .NET SDK
if command -v dotnet >/dev/null 2>&1; then
  SDK_LIST="$(dotnet --list-sdks 2>/dev/null || true)"
  if printf '%s\n' "$SDK_LIST" | grep -q '^11\.'; then
    pass ".NET 11 SDK found: $(printf '%s\n' "$SDK_LIST" | grep '^11\.' | tail -n 1 | awk '{print $1}')"
  else
    warn ".NET 11 SDK not found (required for VllmChat.sln)"
  fi
else
  fail "dotnet CLI not found on PATH"
fi

# 2. Aspire CLI >= 17.0
if command -v aspire >/dev/null 2>&1; then
  ASPIRE_VER="$(aspire --version 2>/dev/null | head -n 1)"
  ASPIRE_MAJOR="${ASPIRE_VER%%.*}"
  if [[ "$ASPIRE_MAJOR" =~ ^[0-9]+$ ]] && (( ASPIRE_MAJOR >= 17 )); then
    pass "Aspire CLI >= 17.0 found: $ASPIRE_VER"
  else
    warn "Aspire CLI version '$ASPIRE_VER' may be older than 17.0"
  fi
else
  fail "aspire CLI not found on PATH"
fi

# 3. Container runtime
if command -v docker >/dev/null 2>&1; then
  if DOCKER_OUT="$(docker info --format '{{.ServerVersion}} {{.OSType}}/{{.Architecture}}' 2>&1)"; then
    pass "Docker daemon reachable: $DOCKER_OUT"
  else
    warn "Docker installed but daemon unreachable (use host .venv vLLM or fix socket perms): $DOCKER_OUT"
  fi
elif command -v podman >/dev/null 2>&1; then
  if PODMAN_OUT="$(podman info --format '{{.Version.Version}}' 2>&1)"; then
    pass "Podman reachable: $PODMAN_OUT"
  else
    warn "Podman installed but unreachable: $PODMAN_OUT"
  fi
else
  warn "Neither docker nor podman found on PATH (required for containerized Aspire vLLM)"
fi

# 4. NuGet restore assets (whichever solution is in CWD)
if [[ -f "VllmChat.sln" ]]; then
  if [[ -f "VllmChat.AppHost/obj/project.assets.json" && -f "VllmChat.Web/obj/project.assets.json" && -f "VllmChat.ServiceDefaults/obj/project.assets.json" ]]; then
    pass "VllmChat.sln NuGet project.assets.json files present"
  else
    warn "VllmChat.sln NuGet assets missing (run: dotnet restore VllmChat.sln)"
  fi
fi
# 5. AMD ROCm / gfx1101 checks
check_gpu_msg() {
  if [[ "$REQUIRE_GFX1101" == "true" ]]; then
    fail "$@"
  else
    warn "$@"
  fi
}

if [[ -e /dev/kfd ]]; then
  if [[ -r /dev/kfd && -w /dev/kfd ]]; then
    pass "/dev/kfd present and read/write accessible"
  else
    check_gpu_msg "/dev/kfd exists but is not rw accessible to $(id -un) (check 'render' group)"
  fi
else
  check_gpu_msg "/dev/kfd not found (ROCm kernel driver not active)"
fi

if ls /dev/dri/renderD* >/dev/null 2>&1; then
  pass "DRI render node(s) present: $(ls /dev/dri/renderD* | tr '\n' ' ')"
else
  check_gpu_msg "No /dev/dri/renderD* device nodes found"
fi

if command -v rocminfo >/dev/null 2>&1; then
  ROCM_OUT="$(rocminfo 2>/dev/null || true)"
  if printf '%s\n' "$ROCM_OUT" | grep -q 'gfx1101'; then
    pass "rocminfo detected gfx1101 target"
  elif [[ "$REQUIRE_GFX1101" != "true" ]] && printf '%s\n' "$ROCM_OUT" | grep -Eq 'gfx[0-9a-f]+'; then
    pass "rocminfo detected an AMD GPU target (verify compatibility for your GPU)"
  else
    check_gpu_msg "rocminfo did not report the required GPU target"
  fi
else
  check_gpu_msg "rocminfo not found on PATH"
fi

if command -v amd-smi >/dev/null 2>&1; then
  pass "amd-smi available"
elif command -v rocm-smi >/dev/null 2>&1; then
  pass "rocm-smi available (note: deprecated in ROCm 10.1+, prefer amd-smi)"
else
  check_gpu_msg "Neither amd-smi nor rocm-smi found"
fi

if command -v rocm >/dev/null 2>&1; then
  ROCM_CLI_VER="$(rocm --version 2>/dev/null | head -n 1 || true)"
  pass "rocm-cli available: $ROCM_CLI_VER"
fi

# 6. Optional Python / ROCm venv checks
if [[ "$CHECK_PYTHON_VENV" == "true" ]] || [[ -n "${VIRTUAL_ENV:-}" ]] || [[ -x ".venv/bin/python" ]]; then
  VENV_PY="${VIRTUAL_ENV:+$VIRTUAL_ENV/bin/python}"
  VENV_PY="${VENV_PY:-.venv/bin/python}"
  if [[ -x "$VENV_PY" ]]; then
    PY_VER="$("$VENV_PY" --version 2>&1)"
    pass "Python venv found ($VENV_PY): $PY_VER"
    if [[ -n "${ROCM_PATH:-}" || -n "${LD_LIBRARY_PATH:-}" ]]; then
      warn "ROCM_PATH or LD_LIBRARY_PATH is set; for AMD ROCm 10.2 pip venv, unset them before launching vLLM"
    fi
    if "$VENV_PY" -c "import torch, vllm" 2>/dev/null; then
      HIP_INFO="$("$VENV_PY" -c "import torch; print(f'torch={torch.__version__} hip={torch.version.hip} cuda_avail={torch.cuda.is_available()}')" 2>/dev/null || true)"
      pass "venv torch+vllm importable: $HIP_INFO"
    else
      warn "venv torch/vllm import check failed in $VENV_PY"
    fi
  else
    warn "Python venv not found at .venv/bin/python"
  fi
fi

# 7. Disk space in current workspace
AVAIL_GB="$(df -BG . | awk 'NR==2 {gsub(/G/,"",$4); print $4}')"
if [[ "$AVAIL_GB" =~ ^[0-9]+$ ]] && (( AVAIL_GB < 20 )); then
  warn "Low free disk space in workspace: ${AVAIL_GB}G (models + images need ~20G+)"
else
  pass "Workspace free disk space: ${AVAIL_GB}G"
fi

echo "=== Summary: $PASS passed, $WARN warnings, $FAIL failed ==="
if (( FAIL > 0 )); then
  exit 1
fi

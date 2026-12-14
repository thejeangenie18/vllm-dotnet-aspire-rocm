"""Estimate vLLM weight and KV-cache memory without loading a model."""

from __future__ import annotations

import argparse
import json
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Sequence

GIB = 1024**3
DTYPE_BYTES = {
    "bf16": 2,
    "fp16": 2,
    "fp32": 4,
    "int8": 1,
    "int4": 0.5,
}
DTYPE_NAMES = {
    "bfloat16": "bf16",
    "float16": "fp16",
    "float32": "fp32",
    "torch.bfloat16": "bf16",
    "torch.float16": "fp16",
    "torch.float32": "fp32",
}


@dataclass(frozen=True)
class Architecture:
    """Transformer fields needed for the KV-cache estimate."""

    layers: int
    kv_heads: int
    head_dim: int


@dataclass(frozen=True)
class Estimate:
    """Memory estimate in binary gigabytes."""

    budget_gib: float
    weights_gib: float
    kv_cache_gib: float
    runtime_overhead_gib: float
    other_reservation_gib: float
    required_gib: float
    headroom_gib: float
    minimum_headroom_gib: float
    verdict: str
    weights_source: str
    context_tokens: int


def read_architecture(config_path: Path) -> Architecture:
    """Read text-model architecture from a Hugging Face config."""
    with config_path.open(encoding="utf-8") as stream:
        config = json.load(stream)
    text_config = config.get("text_config", config)
    if not isinstance(text_config, dict):
        raise ValueError("config.json text_config must be an object")

    def required_int(name: str) -> int:
        value = text_config.get(name)
        if not isinstance(value, int) or isinstance(value, bool) or value <= 0:
            raise ValueError(f"config.json requires a positive integer {name}")
        return value

    layers = required_int("num_hidden_layers")
    attention_heads = required_int("num_attention_heads")
    kv_value = text_config.get("num_key_value_heads", attention_heads)
    if not isinstance(kv_value, int) or isinstance(kv_value, bool):
        raise ValueError("num_key_value_heads must be an integer")
    kv_heads = kv_value
    if kv_heads <= 0:
        raise ValueError("num_key_value_heads must be positive")

    head_dim_value = text_config.get("head_dim")
    if head_dim_value is None:
        hidden_size = required_int("hidden_size")
        if hidden_size % attention_heads:
            raise ValueError("hidden_size is not divisible by attention heads")
        head_dim = hidden_size // attention_heads
    elif (
        isinstance(head_dim_value, int)
        and not isinstance(head_dim_value, bool)
        and head_dim_value > 0
    ):
        head_dim = head_dim_value
    else:
        raise ValueError("head_dim must be a positive integer")
    return Architecture(layers=layers, kv_heads=kv_heads, head_dim=head_dim)


def config_weight_dtype(config_path: Path) -> str:
    """Return the model's declared floating-point weight dtype."""
    with config_path.open(encoding="utf-8") as stream:
        config = json.load(stream)
    text_config = config.get("text_config", config)
    if not isinstance(text_config, dict):
        raise ValueError("config.json text_config must be an object")
    declared = text_config.get("dtype", text_config.get("torch_dtype"))
    if declared is None:
        return "bf16"
    mapped = DTYPE_NAMES.get(str(declared))
    if mapped is None:
        raise ValueError(f"Unsupported declared dtype: {declared}")
    return mapped


def weight_bytes_from_directory(model_dir: Path) -> tuple[int, str]:
    """Read exact safetensors weight bytes without loading tensor data."""
    index_path = model_dir / "model.safetensors.index.json"
    if index_path.is_file():
        with index_path.open(encoding="utf-8") as stream:
            index = json.load(stream)
        metadata = index.get("metadata", {})
        total_size = metadata.get("total_size")
        if (
            not isinstance(total_size, int)
            or isinstance(total_size, bool)
            or total_size <= 0
        ):
            raise ValueError("Safetensors index has invalid metadata.total_size")
        return total_size, "safetensors index metadata"

    weight_files = sorted(model_dir.glob("*.safetensors"))
    if not weight_files:
        raise ValueError("No safetensors weights or index found in model directory")
    return (
        sum(path.stat().st_size for path in weight_files),
        "safetensors file sizes (includes small headers)",
    )


def estimate_memory(
    *,
    vram_gib: float,
    utilization: float,
    context_tokens: int,
    architecture: Architecture,
    kv_dtype_bytes: float,
    weights_gib: float,
    runtime_overhead_gib: float,
    other_reservation_gib: float,
    weights_source: str,
) -> Estimate:
    """Calculate a transparent upper-bound serving memory estimate."""
    if architecture.layers <= 0 or architecture.kv_heads <= 0 or architecture.head_dim <= 0:
        raise ValueError("Architecture layers, kv_heads, and head_dim must be positive")
    numeric_values = (
        vram_gib,
        context_tokens,
        kv_dtype_bytes,
        weights_gib,
        runtime_overhead_gib,
        other_reservation_gib,
    )
    if any(value < 0 for value in numeric_values):
        raise ValueError("Memory, context, and dtype values cannot be negative")
    if not 0 < utilization <= 1:
        raise ValueError("GPU memory utilization must be in (0, 1]")
    if min(vram_gib, context_tokens, weights_gib, kv_dtype_bytes) <= 0:
        raise ValueError("VRAM, context, weights, and KV dtype must be positive")

    kv_bytes_per_token = (
        2
        * architecture.layers
        * architecture.kv_heads
        * architecture.head_dim
        * kv_dtype_bytes
    )
    kv_cache_gib = context_tokens * kv_bytes_per_token / GIB
    budget_gib = vram_gib * utilization
    required_gib = (
        weights_gib
        + kv_cache_gib
        + runtime_overhead_gib
        + other_reservation_gib
    )
    headroom_gib = budget_gib - required_gib
    minimum_headroom_gib = max(0.5, vram_gib * 0.05)
    if headroom_gib < 0:
        verdict = "does not fit"
    elif headroom_gib < minimum_headroom_gib:
        verdict = "tight"
    else:
        verdict = "fits with headroom"
    return Estimate(
        budget_gib=budget_gib,
        weights_gib=weights_gib,
        kv_cache_gib=kv_cache_gib,
        runtime_overhead_gib=runtime_overhead_gib,
        other_reservation_gib=other_reservation_gib,
        required_gib=required_gib,
        headroom_gib=headroom_gib,
        minimum_headroom_gib=minimum_headroom_gib,
        verdict=verdict,
        weights_source=weights_source,
        context_tokens=context_tokens,
    )


def build_parser() -> argparse.ArgumentParser:
    """Build the command-line parser."""
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--model-dir", type=Path)
    source.add_argument("--parameters-b", type=float)
    parser.add_argument("--vram-gib", type=float, required=True)
    parser.add_argument("--context", type=int, default=8192)
    parser.add_argument("--layers", type=int)
    parser.add_argument("--kv-heads", type=int)
    parser.add_argument("--head-dim", type=int)
    parser.add_argument("--weight-dtype", choices=DTYPE_BYTES, default="bf16")
    parser.add_argument("--kv-dtype", choices=DTYPE_BYTES)
    parser.add_argument("--gpu-memory-utilization", type=float, default=0.9)
    parser.add_argument("--runtime-overhead-gib", type=float, default=1.0)
    parser.add_argument("--other-reservation-gib", type=float, default=0.0)
    parser.add_argument("--json", action="store_true", dest="json_output")
    return parser


def resolve_inputs(args: argparse.Namespace) -> tuple[Architecture, float, str, str]:
    """Resolve architecture, weight size, and KV dtype from CLI inputs."""
    if args.model_dir is not None:
        model_dir = args.model_dir.expanduser().resolve()
        config_path = model_dir / "config.json"
        if not config_path.is_file():
            raise ValueError(f"Missing model config: {config_path}")
        architecture = read_architecture(config_path)
        weight_bytes, weights_source = weight_bytes_from_directory(model_dir)
        weights_gib = weight_bytes / GIB
        # Only read config weight dtype if needed as fallback for kv_dtype
        if args.kv_dtype is not None:
            kv_dtype = args.kv_dtype
        else:
            kv_dtype = config_weight_dtype(config_path)
    else:
        if args.parameters_b <= 0:
            raise ValueError("Parameter count must be positive")
        missing = [
            name
            for name in ("layers", "kv_heads", "head_dim")
            if getattr(args, name) is None
        ]
        if missing:
            raise ValueError(
                "Explicit parameter estimates require " + ", ".join(missing)
            )
        architecture = Architecture(
            layers=args.layers,
            kv_heads=args.kv_heads,
            head_dim=args.head_dim,
        )
        weights_gib = (
            args.parameters_b * 1e9 * DTYPE_BYTES[args.weight_dtype] / GIB
        )
        weights_source = (
            f"parameter estimate ({args.parameters_b}B, {args.weight_dtype})"
        )
        kv_dtype = args.kv_dtype or args.weight_dtype
    return architecture, weights_gib, weights_source, kv_dtype


def main(argv: Sequence[str] | None = None) -> int:
    """Run the estimator and return a process exit code."""
    parser = build_parser()
    args = parser.parse_args(argv)
    try:
        architecture, weights_gib, weights_source, kv_dtype = resolve_inputs(args)
        result = estimate_memory(
            vram_gib=args.vram_gib,
            utilization=args.gpu_memory_utilization,
            context_tokens=args.context,
            architecture=architecture,
            kv_dtype_bytes=DTYPE_BYTES[kv_dtype],
            weights_gib=weights_gib,
            runtime_overhead_gib=args.runtime_overhead_gib,
            other_reservation_gib=args.other_reservation_gib,
            weights_source=weights_source,
        )
    except (OSError, ValueError, json.JSONDecodeError) as exc:
        parser.error(str(exc))

    if args.json_output:
        print(json.dumps(asdict(result), indent=2, sort_keys=True))
    else:
        print("vLLM VRAM estimate (not a runtime guarantee)")
        for name, value in asdict(result).items():
            if name.endswith("_gib"):
                print(f"{name}: {value:.3f} GiB")
            else:
                print(f"{name}: {value}")
        print(f"kv_dtype: {kv_dtype}")
        print("Includes estimated runtime overhead; excludes unknown extra workloads.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

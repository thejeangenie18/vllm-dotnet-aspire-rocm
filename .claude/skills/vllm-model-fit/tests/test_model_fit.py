"""Tests for the dependency-free vLLM VRAM estimator."""

from __future__ import annotations

import contextlib
import importlib.util
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path
from types import ModuleType

SCRIPT = Path(__file__).parents[1] / "scripts" / "model_fit.py"


def load_module() -> ModuleType:
    """Load the script without adding its directory to Python's path."""
    spec = importlib.util.spec_from_file_location("model_fit", SCRIPT)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"Cannot load {SCRIPT}")
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


MODEL_FIT = load_module()
GIB = 1024**3


class ArchitectureTests(unittest.TestCase):
    """Configuration parsing tests."""

    def write_config(self, directory: Path, config: dict[str, object]) -> None:
        """Write a model config into a temporary model directory."""
        (directory / "config.json").write_text(
            json.dumps(config), encoding="utf-8"
        )

    def test_derives_head_dim_from_hidden_size(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            model_dir = Path(temporary)
            self.write_config(
                model_dir,
                {
                    "num_hidden_layers": 28,
                    "num_attention_heads": 12,
                    "num_key_value_heads": 2,
                    "hidden_size": 1536,
                    "torch_dtype": "bfloat16",
                },
            )
            architecture = MODEL_FIT.read_architecture(
                model_dir / "config.json"
            )
        self.assertEqual(architecture.layers, 28)
        self.assertEqual(architecture.kv_heads, 2)
        self.assertEqual(architecture.head_dim, 128)

    def test_reads_nested_vision_text_config(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            model_dir = Path(temporary)
            self.write_config(
                model_dir,
                {
                    "text_config": {
                        "num_hidden_layers": 24,
                        "num_attention_heads": 16,
                        "num_key_value_heads": 8,
                        "head_dim": 128,
                        "dtype": "bfloat16",
                    }
                },
            )
            config_path = model_dir / "config.json"
            architecture = MODEL_FIT.read_architecture(config_path)
            self.assertEqual(MODEL_FIT.config_weight_dtype(config_path), "bf16")
        self.assertEqual(architecture.kv_heads, 8)
        self.assertEqual(architecture.head_dim, 128)

    def test_rejects_boolean_architecture_values(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            model_dir = Path(temporary)
            self.write_config(
                model_dir,
                {"num_hidden_layers": True, "num_attention_heads": 1},
            )
            with self.assertRaisesRegex(ValueError, "num_hidden_layers"):
                MODEL_FIT.read_architecture(model_dir / "config.json")


class WeightTests(unittest.TestCase):
    """Weight metadata tests."""

    def test_uses_exact_safetensors_index_size(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            model_dir = Path(temporary)
            (model_dir / "model.safetensors.index.json").write_text(
                json.dumps({"metadata": {"total_size": 3 * GIB}}),
                encoding="utf-8",
            )
            size, source = MODEL_FIT.weight_bytes_from_directory(model_dir)
        self.assertEqual(size, 3 * GIB)
        self.assertIn("index", source)

    def test_sums_unsharded_safetensors_files(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            model_dir = Path(temporary)
            (model_dir / "model.safetensors").write_bytes(b"1234")
            (model_dir / "other.safetensors").write_bytes(b"123456")
            size, source = MODEL_FIT.weight_bytes_from_directory(model_dir)
        self.assertEqual(size, 10)
        self.assertIn("headers", source)

    def test_rejects_missing_weights(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            with self.assertRaisesRegex(ValueError, "No safetensors"):
                MODEL_FIT.weight_bytes_from_directory(Path(temporary))


class EstimateTests(unittest.TestCase):
    """Pure memory calculation tests."""

    def estimate(self, **overrides: object) -> object:
        """Create an estimate with small, deterministic test inputs."""
        values: dict[str, object] = {
            "vram_gib": 16.0,
            "utilization": 1.0,
            "context_tokens": 1024,
            "architecture": MODEL_FIT.Architecture(
                layers=2, kv_heads=2, head_dim=64
            ),
            "kv_dtype_bytes": 2,
            "weights_gib": 1.0,
            "runtime_overhead_gib": 0.0,
            "other_reservation_gib": 0.0,
            "weights_source": "test",
        }
        values.update(overrides)
        return MODEL_FIT.estimate_memory(**values)

    def test_known_kv_cache_value(self) -> None:
        result = self.estimate()
        expected_gib = (2 * 2 * 2 * 64 * 2 * 1024) / GIB
        self.assertAlmostEqual(result.kv_cache_gib, expected_gib)
        self.assertEqual(result.verdict, "fits with headroom")

    def test_does_not_fit(self) -> None:
        result = self.estimate(vram_gib=4.0, utilization=0.9, weights_gib=4.0)
        self.assertEqual(result.verdict, "does not fit")
        self.assertLess(result.headroom_gib, 0)

    def test_tight_fit(self) -> None:
        result = self.estimate(vram_gib=10.0, weights_gib=9.6)
        self.assertEqual(result.verdict, "tight")

    def test_other_server_reduces_headroom(self) -> None:
        result = self.estimate(other_reservation_gib=3.0)
        self.assertEqual(result.other_reservation_gib, 3.0)
        self.assertAlmostEqual(result.required_gib, 3.0 + result.kv_cache_gib + 1)

    def test_rejects_invalid_architecture(self) -> None:
        architecture = MODEL_FIT.Architecture(layers=0, kv_heads=2, head_dim=64)
        with self.assertRaisesRegex(ValueError, "Architecture"):
            self.estimate(architecture=architecture)


class CliTests(unittest.TestCase):
    """Command-line behavior tests."""

    def test_explicit_architecture_json(self) -> None:
        output = io.StringIO()
        with contextlib.redirect_stdout(output):
            exit_code = MODEL_FIT.main(
                [
                    "--parameters-b",
                    "1.5",
                    "--layers",
                    "28",
                    "--kv-heads",
                    "2",
                    "--head-dim",
                    "128",
                    "--vram-gib",
                    "12",
                    "--context",
                    "8192",
                    "--json",
                ]
            )
        result = json.loads(output.getvalue())
        self.assertEqual(exit_code, 0)
        self.assertEqual(result["context_tokens"], 8192)
        self.assertIn(result["verdict"], {"fits with headroom", "tight"})
        self.assertAlmostEqual(result["weights_gib"], 3e9 / GIB)

    def test_missing_architecture_is_an_input_error(self) -> None:
        with contextlib.redirect_stderr(io.StringIO()):
            with self.assertRaises(SystemExit) as raised:
                MODEL_FIT.main(["--parameters-b", "2", "--vram-gib", "12"])
        self.assertEqual(raised.exception.code, 2)


if __name__ == "__main__":
    unittest.main()

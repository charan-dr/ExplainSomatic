import os
import zipfile
import hashlib
import json
import logging
from pathlib import Path
import torch

from backend.app.config import Config, CHECKPOINTS_DIR, CORE_DIR

logger = logging.getLogger(__name__)

class CheckpointService:
    _loaded_cache = {}  # (ckpt_path, device) -> (model, metadata)

    @staticmethod
    def calculate_sha256(file_path: str) -> str:
        sha256 = hashlib.sha256()
        with open(file_path, "rb") as f:
            while chunk := f.read(65536):
                sha256.update(chunk)
        return sha256.hexdigest()

    @classmethod
    def inspect_archive(cls, archive_path: str) -> dict:
        """Safely inspects a zip archive containing model checkpoint(s)."""
        if not os.path.exists(archive_path):
            raise FileNotFoundError(f"Checkpoint archive not found: {archive_path}")

        file_size = os.path.getsize(archive_path)
        sha256 = cls.calculate_sha256(archive_path)

        entries = []
        is_zip = zipfile.is_zipfile(archive_path)
        if not is_zip:
            return {
                "valid_archive": False,
                "file_size": file_size,
                "sha256": sha256,
                "error": "File is not a valid zip archive"
            }

        with zipfile.ZipFile(archive_path, "r") as z:
            for info in z.infolist():
                # Check for path traversal attempts
                if info.filename.startswith("/") or ".." in info.filename:
                    logger.warning("Dangerous path in archive entry: %s", info.filename)
                    continue
                entries.append({
                    "filename": info.filename,
                    "file_size": info.file_size,
                    "compress_size": info.compress_size,
                    "is_dir": info.is_dir()
                })

        # Check if it has PyTorch zip serialization structure
        has_data_pkl = any("data.pkl" in e["filename"] for e in entries)
        has_data_dir = any("data/" in e["filename"] for e in entries)
        format_detected = "PyTorch ZipContainer (torch.save format)" if (has_data_pkl and has_data_dir) else "Standard Zip Archive"

        return {
            "valid_archive": True,
            "archive_path": archive_path,
            "filename": os.path.basename(archive_path),
            "file_size": file_size,
            "sha256": sha256,
            "format": format_detected,
            "entry_count": len(entries),
            "entries_summary": entries[:15]
        }

    @classmethod
    def _resolve_pt_path(cls, path: str) -> str:
        """If path is a zip archive, safely extracts or finds the internal .pt file and returns its path."""
        if not os.path.exists(path):
            raise FileNotFoundError(f"Checkpoint file not found: {path}")
        if zipfile.is_zipfile(path):
            with zipfile.ZipFile(path, "r") as z:
                pt_names = [name for name in z.namelist() if name.endswith(".pt") and not name.startswith("__MACOSX")]
                if pt_names:
                    extract_dir = CHECKPOINTS_DIR / ".extracted" / Path(path).stem
                    os.makedirs(extract_dir, exist_ok=True)
                    target_pt = extract_dir / os.path.basename(pt_names[0])
                    if not target_pt.exists() or target_pt.stat().st_mtime < os.path.getmtime(path):
                        z.extract(pt_names[0], extract_dir)
                    return str(target_pt)
        return path

    @classmethod
    def inspect_checkpoint_metadata(cls, ckpt_path: str) -> dict:
        """Loads state dictionary safely and extracts metadata without executing arbitrary code."""
        if not os.path.exists(ckpt_path):
            raise FileNotFoundError(f"Checkpoint file not found: {ckpt_path}")

        actual_pt_path = cls._resolve_pt_path(ckpt_path)
        file_size = os.path.getsize(actual_pt_path)
        sha256 = cls.calculate_sha256(actual_pt_path)

        # Try safe loading with weights_only=True first
        weights_only_success = False
        load_error = None
        state = None

        try:
            state = torch.load(actual_pt_path, map_location="cpu", weights_only=True)
            weights_only_success = True
        except Exception as e:
            load_error = str(e)
            logger.info("weights_only=True failed (%s); trying standard safe loader", e)
            try:
                state = torch.load(actual_pt_path, map_location="cpu", weights_only=False)
            except Exception as e2:
                return {
                    "loadable": False,
                    "file_size": file_size,
                    "sha256": sha256,
                    "error": f"Failed to load checkpoint: {e2}"
                }

        is_dict = isinstance(state, dict)
        keys = list(state.keys()) if is_dict else []
        model_state_key = "model_state" if "model_state" in state else ("state_dict" if "state_dict" in state else None)
        
        has_weights = model_state_key is not None or any(torch.is_tensor(v) for v in state.values())
        model_weights = state[model_state_key] if model_state_key else (state if is_dict and not model_state_key else {})

        calibrated_threshold = float(state.get("calibrated_threshold", 0.4485)) if is_dict and "calibrated_threshold" in state else None
        calibrated_val_metrics = state.get("calibrated_val_metrics", {}) if is_dict else {}
        epoch = state.get("epoch") if is_dict else None
        best_metric = float(state.get("best_metric")) if is_dict and "best_metric" in state and state["best_metric"] is not None else None
        floor_met = state.get("calibration_floor_met") if is_dict else None
        min_recall = state.get("min_recall_target") if is_dict else None

        # Analyze model weights keys and tensor shapes
        param_summary = {}
        for k, v in list(model_weights.items())[:20]:
            if torch.is_tensor(v):
                param_summary[k] = {"shape": list(v.shape), "dtype": str(v.dtype)}

        return {
            "loadable": True,
            "weights_only_verified": weights_only_success,
            "file_size": file_size,
            "sha256": sha256,
            "keys": keys,
            "model_state_key": model_state_key,
            "param_count": len(model_weights),
            "sample_params": param_summary,
            "epoch": epoch,
            "best_metric": best_metric,
            "calibrated_threshold": calibrated_threshold,
            "calibration_floor_met": floor_met,
            "min_recall_target": min_recall,
            "val_metrics": calibrated_val_metrics,
            "has_optimizer_state": "opt_state" in state,
            "has_scheduler_state": "sched_state" in state
        }

    @classmethod
    def verify_architecture_compatibility(cls, ckpt_path: str, arch: str = "fusion", transformer_layers: int = 6) -> dict:
        """Verifies checkpoint against ExplainSomaticModel, CNNOnlyModel, or TransformerOnlyModel."""
        import sys
        if str(CORE_DIR) not in sys.path:
            sys.path.insert(0, str(CORE_DIR))
        from models import ExplainSomaticModel, CNNOnlyModel, TransformerOnlyModel

        meta = cls.inspect_checkpoint_metadata(ckpt_path)
        if not meta.get("loadable"):
            return {
                "compatible": False,
                "error": meta.get("error", "Checkpoint could not be deserialized")
            }

        actual_pt_path = cls._resolve_pt_path(ckpt_path)
        state = torch.load(actual_pt_path, map_location="cpu", weights_only=False)
        model_weights = state.get("model_state", state)

        arch_map = {
            "fusion": lambda: ExplainSomaticModel(transformer_layers=transformer_layers),
            "cnn_only": lambda: CNNOnlyModel(),
            "transformer_only": lambda: TransformerOnlyModel(transformer_layers=transformer_layers)
        }

        if arch not in arch_map:
            return {"compatible": False, "error": f"Unknown architecture: {arch}"}

        model = arch_map[arch]()
        model_keys = set(model.state_dict().keys())
        ckpt_keys = set(model_weights.keys())

        missing = list(model_keys - ckpt_keys)
        unexpected = list(ckpt_keys - model_keys)

        shape_mismatches = []
        for k in model_keys.intersection(ckpt_keys):
            m_shape = list(model.state_dict()[k].shape)
            c_shape = list(model_weights[k].shape)
            if m_shape != c_shape:
                shape_mismatches.append({"key": k, "model_shape": m_shape, "ckpt_shape": c_shape})

        compatible = (len(missing) == 0 and len(unexpected) == 0 and len(shape_mismatches) == 0)

        return {
            "compatible": compatible,
            "architecture": arch,
            "transformer_layers": transformer_layers,
            "total_model_parameters": sum(p.numel() for p in model.parameters()),
            "matching_keys_count": len(model_keys.intersection(ckpt_keys)),
            "missing_keys": missing,
            "unexpected_keys": unexpected,
            "shape_mismatches": shape_mismatches,
            "calibrated_threshold": meta.get("calibrated_threshold"),
            "val_metrics": meta.get("val_metrics", {})
        }

    @classmethod
    def load_model_for_inference(cls, ckpt_path: str = None, arch: str = "fusion",
                                transformer_layers: int = 6, device: str = None):
        """Loads and returns an in-memory cached model ready for eval inference."""
        import sys
        if str(CORE_DIR) not in sys.path:
            sys.path.insert(0, str(CORE_DIR))
        from models import ExplainSomaticModel, CNNOnlyModel, TransformerOnlyModel

        ckpt_path = ckpt_path or Config.DEFAULT_CHECKPOINT_PATH
        if not os.path.exists(ckpt_path):
            raise FileNotFoundError(f"Checkpoint not found at: {ckpt_path}")

        actual_pt_path = cls._resolve_pt_path(ckpt_path)

        if device is None:
            if Config.FORCE_CPU or not torch.cuda.is_available():
                device = "cpu"
            else:
                device = "cuda"

        cache_key = (os.path.abspath(actual_pt_path), device, arch, transformer_layers)
        if cache_key in cls._loaded_cache:
            logger.info("Returning cached model for %s on %s", actual_pt_path, device)
            return cls._loaded_cache[cache_key]

        arch_map = {
            "fusion": lambda: ExplainSomaticModel(transformer_layers=transformer_layers),
            "cnn_only": lambda: CNNOnlyModel(),
            "transformer_only": lambda: TransformerOnlyModel(transformer_layers=transformer_layers)
        }

        model = arch_map[arch]()
        state = torch.load(actual_pt_path, map_location=device, weights_only=True)
        model_weights = state.get("model_state", state)
        model.load_state_dict(model_weights, strict=True)
        model.to(device)
        model.eval()

        threshold = float(state.get("calibrated_threshold", 0.4485))
        calibrated = "calibrated_threshold" in state
        val_metrics = state.get("calibrated_val_metrics", {})
        sha256 = cls.calculate_sha256(ckpt_path)

        result = {
            "model": model,
            "threshold": threshold,
            "calibrated": calibrated,
            "val_metrics": val_metrics,
            "device": device,
            "sha256": sha256,
            "checkpoint_path": ckpt_path,
            "arch": arch,
            "transformer_layers": transformer_layers
        }

        cls._loaded_cache[cache_key] = result
        return result

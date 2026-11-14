import os
import sys
import pytest
import json
import torch
from pathlib import Path

# Setup paths
BASE_DIR = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(BASE_DIR))
sys.path.insert(0, str(BASE_DIR / "core"))

from backend.app import create_app
from backend.app.config import Config
from backend.app.services.checkpoint_service import CheckpointService
from backend.app.services.objective1_adapter import Objective1Adapter
from backend.app.services.objective2_adapter import Objective2Adapter
from backend.app.services.objective3_adapter import Objective3Adapter
from backend.app.services.annotation_service import AnnotationService
from backend.app.repositories.job_repository import JobRepository
from models import ExplainSomaticModel, CNNOnlyModel

@pytest.fixture
def app():
    app = create_app()
    app.config["TESTING"] = True
    return app

@pytest.fixture
def client(app):
    return app.test_client()

# --- 1. Health and System Status Tests ---

def test_health_endpoint(client):
    res = client.get("/api/health")
    assert res.status_code == 200
    data = res.get_json()
    assert data["status"] == "healthy"
    assert data["service"] == "ExplainSomatic API"

def test_system_status_endpoint(client):
    res = client.get("/api/system/status")
    assert res.status_code == 200
    data = res.get_json()
    assert data["status"] == "operational"
    assert data["checkpoint_available"] is True
    assert data["objective1_status"] == "ready"
    assert data["objective2_status"] == "not_configured"
    assert data["objective3_status"] == "ready"
    assert "calibrated_threshold" in data

def test_models_endpoint(client):
    res = client.get("/api/models")
    assert res.status_code == 200
    data = res.get_json()
    models = data["models"]
    assert len(models) >= 3
    fusion = next(m for m in models if m["id"] == "dual_stream_fusion")
    assert fusion["transformer_layers"] == 6
    assert fusion["calibrated_threshold"] == 0.4485

def test_objectives_endpoint(client):
    res = client.get("/api/objectives")
    assert res.status_code == 200
    data = res.get_json()
    obj2 = next(o for o in data["objectives"] if o["id"] == "objective_2")
    assert obj2["status"] == "not_configured"

def test_objective2_status_endpoint(client):
    res = client.get("/api/objectives/objective2/status")
    assert res.status_code == 200
    data = res.get_json()
    assert data["status"] == "not_configured"
    assert data["is_ready"] is False

# --- 2. Checkpoint Inspection & Validation Tests ---

def test_checkpoint_service_metadata():
    ckpt_path = Config.DEFAULT_CHECKPOINT_PATH
    meta = CheckpointService.inspect_checkpoint_metadata(ckpt_path)
    assert meta["loadable"] is True
    assert meta["weights_only_verified"] is True
    assert meta["epoch"] == 3
    assert abs(meta["calibrated_threshold"] - 0.448478) < 1e-4
    assert meta["calibration_floor_met"] is True

def test_checkpoint_architecture_verification():
    ckpt_path = Config.DEFAULT_CHECKPOINT_PATH
    # 6 layers -> exact match
    compat6 = CheckpointService.verify_architecture_compatibility(ckpt_path, arch="fusion", transformer_layers=6)
    assert compat6["compatible"] is True
    assert len(compat6["missing_keys"]) == 0
    assert len(compat6["unexpected_keys"]) == 0

    # 4 layers -> mismatch
    compat4 = CheckpointService.verify_architecture_compatibility(ckpt_path, arch="fusion", transformer_layers=4)
    assert compat4["compatible"] is False
    assert len(compat4["unexpected_keys"]) > 0

    # cnn_only -> mismatch
    compat_cnn = CheckpointService.verify_architecture_compatibility(ckpt_path, arch="cnn_only")
    assert compat_cnn["compatible"] is False

def test_checkpoint_missing_file_error():
    with pytest.raises(FileNotFoundError):
        CheckpointService.inspect_checkpoint_metadata("non_existent_file.pt")

# --- 3. Scientific Integration Tests ---

def test_inference_tensors():
    loaded = CheckpointService.load_model_for_inference(Config.DEFAULT_CHECKPOINT_PATH, transformer_layers=6)
    model = loaded["model"]
    
    # Controlled synthetic batch
    torch.manual_seed(101)
    pileup = torch.randn(2, 5, 64, 21)
    ctx = torch.randint(0, 4, (2, 301))

    res = Objective1Adapter.run_inference(model, pileup, ctx)
    assert len(res["logits"]) == 2
    assert len(res["probabilities"]) == 2
    for p in res["probabilities"]:
        assert 0.0 <= p <= 1.0

def test_gradcam_target_class_handling():
    loaded = CheckpointService.load_model_for_inference(Config.DEFAULT_CHECKPOINT_PATH, transformer_layers=6)
    model = loaded["model"]
    
    torch.manual_seed(202)
    pileup = torch.randn(1, 5, 64, 21)
    ctx = torch.randint(0, 4, (1, 301))

    # Variant target class (1)
    cam_pos = Objective1Adapter.compute_gradcam(model, pileup, ctx, target_class=1)
    assert cam_pos.shape == (64, 21)
    assert 0.0 <= cam_pos.min().item() <= cam_pos.max().item() <= 1.0

    # Reference target class (0)
    cam_neg = Objective1Adapter.compute_gradcam(model, pileup, ctx, target_class=0)
    assert cam_neg.shape == (64, 21)
    assert 0.0 <= cam_neg.min().item() <= cam_neg.max().item() <= 1.0

# --- 4. Annotation Service Tests ---

def test_annotation_service_structure():
    ann = AnnotationService.annotate_variant("chr21", 15043201, "G", "A", genome_build="GRCh38")
    assert ann["chrom"] == "chr21"
    assert ann["pos"] == 15043201
    assert len(ann["sources"]) >= 3
    # Check that COSMIC and OncoKB report clean unauthenticated status
    sources = {s["source"]: s for s in ann["sources"]}
    assert "ClinVar" in sources
    assert "COSMIC" in sources
    assert "OncoKB" in sources
    assert "detail" in sources["COSMIC"]
    assert sources["OncoKB"]["found"] is False

# --- 5. Job Creation and Pipeline End-to-End ---

def test_job_submission_and_persistence(client):
    res = client.post("/api/analysis", json={
        "genome_build": "GRCh38",
        "max_candidates": 3,
        "decision_threshold": 0.4485
    })
    assert res.status_code == 201
    data = res.get_json()
    job_id = data["job_id"]
    assert job_id is not None

    # Retrieve status
    status_res = client.get(f"/api/analysis/{job_id}")
    assert status_res.status_code == 200
    job_info = status_res.get_json()["job"]
    assert job_info["id"] == job_id
    assert job_info["status"] in ["queued", "running", "completed"]

def test_dashboard_metrics(client):
    res = client.get("/api/dashboard")
    assert res.status_code == 200
    data = res.get_json()
    assert "metrics" in data
    assert "total_jobs" in data["metrics"]
    assert "vaf_distribution" in data["metrics"]

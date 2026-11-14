import os
import sys
from pathlib import Path
import pytest

BASE_DIR = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(BASE_DIR))
sys.path.insert(0, str(BASE_DIR / "core"))

from backend.app import create_app

@pytest.fixture
def client():
    app = create_app()
    app.config["TESTING"] = True
    with app.test_client() as client:
        yield client

def test_datasets_matrix_endpoint(client):
    res = client.get("/api/datasets")
    assert res.status_code == 200
    data = res.get_json()
    assert "datasets" in data
    assert len(data["datasets"]) == 5
    
    names = [d["name"] for d in data["datasets"]]
    assert "SEQC2 (HCC1395)" in names
    assert "TCGA multi-cancer MAF files" in names
    assert "gnomAD v4 (South Asian subset)" in names
    assert "ClinVar" in names
    assert "COSMIC signatures" in names

def test_cosmic_signatures_endpoint(client):
    res = client.get("/api/datasets/cosmic/signatures")
    assert res.status_code == 200
    data = res.get_json()
    assert data["total_signatures"] == 49
    assert "SBS1" in data["documented_signatures"]
    assert "SBS2" in data["documented_signatures"]

def test_gnomad_filter_endpoint(client):
    res = client.post("/api/datasets/gnomad/filter", json={
        "chrom": "chr1",
        "pos": 1004726,
        "ref": "G",
        "alt": "A",
        "threshold": 0.001
    })
    assert res.status_code == 200
    data = res.get_json()
    assert data["is_germline_filtered"] is True
    assert data["af_sas"] >= 0.001

def test_tcga_cohorts_endpoint(client):
    res = client.get("/api/datasets/tcga/cohorts")
    assert res.status_code == 200
    data = res.get_json()
    assert data["total_cohorts"] >= 6
    assert "TCGA-BRCA" in data["cohorts"]

def test_models_includes_seqc2_trained(client):
    res = client.get("/api/models")
    assert res.status_code == 200
    models = res.get_json()["models"]
    seqc2_model = next((m for m in models if m["id"] == "seqc2_trained_fusion"), None)
    assert seqc2_model is not None
    assert seqc2_model["status"] == "production_ready"
    assert seqc2_model["calibrated_threshold"] == 0.9726

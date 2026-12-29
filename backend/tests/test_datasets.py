import sys
from pathlib import Path
from unittest.mock import patch, MagicMock
import pytest
import requests

BASE_DIR = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(BASE_DIR))
sys.path.insert(0, str(BASE_DIR / "core"))

from backend.app import create_app
from backend.app.models.database import get_db_connection
from backend.app.services.gnomad_service import GnomadFilterService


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
    assert len(data["datasets"]) == 3

    by_id = {d["id"]: d for d in data["datasets"]}
    assert "seqc2_hcc1395" in by_id
    assert "gnomad_v4_sas" in by_id
    assert by_id["gnomad_v4_sas"]["status"] == "integrated"
    assert "clinvar_grch38" in by_id


def test_gnomad_filter_lookup_and_unavailable_fallback(client):
    # Mock network failure on an uncached locus -> must return not found / unavailable, never guess
    with patch("backend.app.services.gnomad_service.requests.post", side_effect=requests.exceptions.Timeout("timeout")):
        # Use a locus unlikely to exist cleanly or force refresh
        res = client.post("/api/datasets/gnomad/filter", json={
            "chrom": "chr21",
            "pos": 99999991,
            "ref": "A",
            "alt": "T",
            "refresh": True,
        })
        assert res.status_code == 200
        data = res.get_json()
        assert data["filter_status"] == "not found / unavailable"
        assert data["af_sas"] is None
        assert data["af_global"] is None


def test_gnomad_graphql_parsing_and_threshold_classification():
    mock_resp = MagicMock()
    mock_resp.status_code = 200
    mock_resp.json.return_value = {
        "data": {
            "v0": {
                "variant_id": "21-99999992-C-T",
                "rsids": ["rs99999992"],
                "joint": {
                    "ac": 100,
                    "an": 10000,
                    "populations": [
                        {"id": "nfe", "ac": 50, "an": 5000},
                        {"id": "sas", "ac": 25, "an": 5000},
                    ],
                },
                "genome": None,
                "exome": None,
            }
        }
    }

    try:
        with patch("backend.app.services.gnomad_service.requests.post", return_value=mock_resp):
            flagged = GnomadFilterService.lookup_variant(
                "chr21", 99999992, "C", "T", threshold=0.001, refresh=True
            )
            assert flagged["gnomad_status"] == "found"
            assert flagged["rsid"] == "rs99999992"
            assert abs(flagged["af_sas"] - 0.005) < 1e-6
            assert abs(flagged["af_global"] - 0.01) < 1e-6
            assert flagged["filter_status"] == "Flagged germline"

            # Now same cached variant with stricter 0.02 threshold -> Kept offline from SQLite cache
            kept_offline = GnomadFilterService.lookup_variant(
                "chr21", 99999992, "C", "T", threshold=0.02, allow_network=False
            )
            assert kept_offline["from_cache"] is True
            assert kept_offline["filter_status"] == "Kept"
    finally:
        conn = get_db_connection()
        conn.execute("DELETE FROM gnomad_cache WHERE variant_id = '21-99999992-C-T'")
        conn.commit()
        conn.close()


def test_models_uses_best_pt_only(client):
    res = client.get("/api/models")
    assert res.status_code == 200
    models = res.get_json()["models"]
    ids = {m["id"] for m in models}
    assert "dual_stream_fusion" in ids
    assert "seqc2_trained_fusion" not in ids
    fusion = next(m for m in models if m["id"] == "dual_stream_fusion")
    assert abs(fusion["calibrated_threshold"] - 0.4485) < 1e-4

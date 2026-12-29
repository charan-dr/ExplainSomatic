import sys
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(BASE_DIR))
sys.path.insert(0, str(BASE_DIR / "core"))

from backend.app import create_app


def test_full_pipeline():
    app = create_app()
    client = app.test_client()

    # 1. Verify precomputed SEQC2 HCC1395 chr21 job is loaded and visible across endpoints
    hist_res = client.get("/api/analysis")
    assert hist_res.status_code == 200
    jobs = hist_res.get_json()["jobs"]
    assert len(jobs) >= 1
    job = next(j for j in jobs if j["id"] == "seqc2-hcc1395-chr21-test200")
    job_id = job["id"]
    assert job["status"] == "completed"
    assert "SEQC2 HCC1395 chr21 evaluation (200 candidates)" == job["config"]["dataset_name"]
    assert job["config"]["checkpoint_name"] == "best.pt"

    # 2. Verify Results & Truth Metrics (200 candidates)
    res = client.get(f"/api/analysis/{job_id}/results")
    assert res.status_code == 200
    data = res.get_json()
    assert data["variants"]["total"] == 200
    items = data["variants"]["items"]
    assert len(items) == 200
    tm = data["truth_metrics"]
    assert tm["labeled_count"] == 200
    assert tm["tp"] + tm["fp"] + tm["tn"] + tm["fn"] == 200

    # 3. Verify 64x21 Grad-CAM and 301-long attention profile
    first_var = items[0]
    exp_res = client.get(f"/api/analysis/{job_id}/explanations/{first_var['variant_key']}")
    assert exp_res.status_code == 200
    exp_data = exp_res.get_json()
    heatmap = exp_data["data"]["pileup_heatmap"]
    attn = exp_data["data"]["context_attention"]
    assert len(heatmap) == 64 and len(heatmap[0]) == 21
    assert len(attn) == 301

    # 4. Verify HTML Report renders provenance & RUO notice
    rep_res = client.get(f"/api/analysis/{job_id}/report?format=html")
    assert rep_res.status_code == 200
    html_text = rep_res.get_data(as_text=True)
    assert "SEQC2 HCC1395 chr21 evaluation (200 candidates)" in html_text
    assert "best.pt" in html_text
    assert "RESEARCH USE ONLY" in html_text

    # 5. Verify Dashboard & Population filter status
    dash_res = client.get("/api/dashboard")
    assert dash_res.status_code == 200
    metrics = dash_res.get_json()["metrics"]
    assert metrics["default_job_id"] == "seqc2-hcc1395-chr21-test200"
    assert metrics["total_candidates"] == 200
    assert metrics["truth_metrics"]["labeled_count"] == 200

    gnomad_res = client.get("/api/datasets/gnomad/filter")
    assert gnomad_res.status_code == 200
    assert gnomad_res.get_json()["status"] in ("integrated", "online_ready")

    # 6. Verify Population Filter job endpoint works offline from SQLite cache
    gnomad_job_res = client.get(f"/api/datasets/gnomad/job/{job_id}?offline=1&threshold=0.001")
    assert gnomad_job_res.status_code == 200
    gjob = gnomad_job_res.get_json()
    assert gjob["summary"]["candidates_before"] == 200
    assert gjob["dataset"] == "gnomad_r4"
    assert len(gjob["candidates"]) == 200

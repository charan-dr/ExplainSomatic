import sys
import time
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(BASE_DIR))
sys.path.insert(0, str(BASE_DIR / "core"))

from backend.app import create_app

def test_full_pipeline():
    app = create_app()
    client = app.test_client()

    print("=== 1. Submitting analysis job ===")
    res = client.post("/api/analysis", json={
        "genome_build": "GRCh38",
        "max_candidates": 4,
        "decision_threshold": 0.4485
    })
    assert res.status_code == 201
    job_id = res.get_json()["job_id"]
    print("Job submitted:", job_id)

    print("\n=== 2. Polling job execution ===")
    completed = False
    for i in range(40):
        time.sleep(1)
        status_res = client.get(f"/api/analysis/{job_id}")
        assert status_res.status_code == 200
        job_info = status_res.get_json()["job"]
        stage = job_info["stage"]
        progress = job_info["progress_percent"]
        status = job_info["status"]
        print(f"[{i+1}s] Stage: {stage} ({progress}%) - Status: {status}")
        if status in ["completed", "failed"]:
            completed = True
            break

    assert completed is True
    assert status == "completed", f"Job failed with error: {job_info.get('error_message')}"

    print("\n=== 3. Checking Results ===")
    res = client.get(f"/api/analysis/{job_id}/results")
    assert res.status_code == 200
    data = res.get_json()
    assert data["variants"]["total"] >= 4
    for v in data["variants"]["items"]:
        v_key = v["variant_key"]
        vaf = v["vaf"] * 100
        prob = v["probability"]
        call = v["is_variant_call"]
        print(f"  {v_key}: depth={v['depth']}x, vaf={vaf:.1f}%, prob={prob:.4f}, call={call}")

    print("\n=== 4. Checking Explanation Details ===")
    first_var = data["variants"]["items"][0]
    exp_res = client.get(f"/api/analysis/{job_id}/explanations/{first_var['variant_key']}")
    assert exp_res.status_code == 200
    exp_data = exp_res.get_json()
    assert len(exp_data["top_reads"]) > 0
    assert len(exp_data["top_context_offsets"]) > 0
    print(f"  Top reads for {first_var['variant_key']}: {exp_data['top_reads']}")
    print(f"  Top offsets for {first_var['variant_key']}: {exp_data['top_context_offsets']}")

    print("\n=== 5. Checking Report HTML ===")
    rep_res = client.get(f"/api/analysis/{job_id}/report?format=html")
    assert rep_res.status_code == 200
    html_text = rep_res.get_data(as_text=True)
    assert "ExplainSomatic" in html_text
    assert "RESEARCH USE ONLY" in html_text
    print("Report HTML validated. Length:", len(html_text))

    print("\n=== 6. Checking Dashboard Metrics ===")
    dash_res = client.get("/api/dashboard")
    assert dash_res.status_code == 200
    metrics = dash_res.get_json()["metrics"]
    assert metrics["completed_jobs"] >= 1
    assert metrics["total_candidates"] >= 4
    print("Dashboard metrics validated:", metrics)

if __name__ == "__main__":
    test_full_pipeline()
    print("\nALL END-TO-END VERIFICATIONS PASSED!")

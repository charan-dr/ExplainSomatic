import io
import sys
import time
from pathlib import Path
import pytest

BASE_DIR = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(BASE_DIR))
sys.path.insert(0, str(BASE_DIR / "core"))

from backend.app import create_app
from backend.app.models.database import get_db_connection
from backend.app.services.bam_service import BamService


@pytest.fixture
def client():
    app = create_app()
    app.config["TESTING"] = True
    with app.test_client() as client:
        yield client


def test_demo_bam_info_and_download(client):
    res = client.get("/api/bam/demo")
    assert res.status_code == 200
    data = res.get_json()
    assert data["bam_filename"] == "demo_chr21_mini.bam"
    assert data["summary"]["total_alignments"] == 154
    assert len(data["detected_candidates"]) == 2

    dl_res = client.get("/api/bam/demo/download/bam")
    assert dl_res.status_code == 200
    assert len(dl_res.data) > 500


def test_bam_inspect_upload(client):
    bam_path, _ = BamService.ensure_demo_bam_files()
    raw = bam_path.read_bytes()
    res = client.post(
        "/api/bam/inspect",
        data={"bam_file": (io.BytesIO(raw), "mini_check.bam")},
        content_type="multipart/form-data",
    )
    assert res.status_code == 200
    body = res.get_json()
    assert body["source"] == "uploaded_file"
    assert body["summary"]["total_alignments"] == 154
    assert len(body["summary"]["sample_alignments"]) > 0


def test_mini_bam_submit_real_inference_and_locus_reads(client):
    res = client.post("/api/bam/demo/submit", json={"decision_threshold": 0.4485, "device": "cpu"})
    assert res.status_code == 201
    job_id = res.get_json()["job_id"]

    try:
        # Poll worker completion (typically ~1.5s for 2 candidates)
        status = None
        for _ in range(40):
            st_res = client.get(f"/api/analysis/{job_id}")
            assert st_res.status_code == 200
            status = st_res.get_json()["job"]["status"]
            if status in ("completed", "failed"):
                break
            time.sleep(0.25)

        assert status == "completed"

        results_res = client.get(f"/api/analysis/{job_id}/results")
        assert results_res.status_code == 200
        variants = results_res.get_json()["variants"]["items"]
        assert len(variants) == 2

        first = variants[0]
        assert 0.0 <= first["probability"] <= 1.0

        reads_res = client.get(
            f"/api/analysis/{job_id}/bam-reads",
            query_string={
                "chrom": first["chrom"],
                "pos_1based": first["pos_1based"],
                "ref": first["ref"],
            },
        )
        assert reads_res.status_code == 200
        rdata = reads_res.get_json()
        assert rdata["bam_available"] is True
        assert rdata["depth"] == first["depth"]
        assert rdata["alt_count"] == first["alt_count"]
        assert len(rdata["reads"]) > 0
        assert len(rdata["ref_window_21bp"]) == 21

        # Verify Dashboard ignores mini BAM job and stays scoped to seqc2-hcc1395-chr21-test200
        dash_res = client.get("/api/dashboard")
        assert dash_res.status_code == 200
        assert dash_res.get_json()["metrics"]["total_candidates"] == 200

        # Verify DELETE /api/analysis/<job_id> works cleanly on mini BAM job
        del_res = client.delete(f"/api/analysis/{job_id}")
        assert del_res.status_code == 200
        assert client.get(f"/api/analysis/{job_id}").status_code == 404
    finally:
        # Keep the default DB clean with the precomputed SEQC2 job until user runs one
        conn = get_db_connection()
        conn.execute("DELETE FROM analysis_jobs WHERE id = ?", (job_id,))
        conn.commit()
        conn.close()

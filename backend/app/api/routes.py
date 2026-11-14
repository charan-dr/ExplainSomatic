import os
import shutil
import logging
from pathlib import Path
from flask import Blueprint, request, jsonify, send_file, current_app
from werkzeug.utils import secure_filename

from backend.app.config import Config, UPLOADS_DIR, CHECKPOINTS_DIR, OUTPUTS_DIR
from backend.app.repositories.job_repository import JobRepository
from backend.app.services.checkpoint_service import CheckpointService
from backend.app.services.job_service import JobService
from backend.app.services.objective2_adapter import Objective2Adapter
from backend.app.services.report_service import ReportService
from backend.app.services.dataset_service import DatasetService
from backend.app.services.cosmic_service import COSMICSignatureService
from backend.app.services.gnomad_service import GnomadFilterService
from backend.app.services.tcga_service import TCGAEvaluationService
import backend.app.utils.pysam_compat as pysam_compat

logger = logging.getLogger(__name__)

api_bp = Blueprint("api", __name__, url_prefix="/api")

# --- System & Health ---

@api_bp.route("/health", methods=["GET"])
def health():
    return jsonify({
        "status": "healthy",
        "service": "ExplainSomatic API",
        "version": "1.0.0"
    })

@api_bp.route("/system/status", methods=["GET"])
def system_status():
    import torch
    import platform

    has_cuda = torch.cuda.is_available()
    gpu_name = torch.cuda.get_device_name(0) if has_cuda else None
    
    # Check default checkpoint
    default_ckpt = Config.DEFAULT_CHECKPOINT_PATH
    ckpt_available = os.path.exists(default_ckpt)
    ckpt_meta = CheckpointService.inspect_checkpoint_metadata(default_ckpt) if ckpt_available else None

    return jsonify({
        "status": "operational",
        "platform": platform.platform(),
        "python_version": platform.python_version(),
        "torch_version": torch.__version__,
        "cuda_available": has_cuda,
        "gpu_name": gpu_name,
        "pysam_native": pysam_compat.HAS_NATIVE_PYSAM,
        "pysam_backend": "native" if pysam_compat.HAS_NATIVE_PYSAM else "pure_python_compat",
        "checkpoint_available": ckpt_available,
        "checkpoint_path": default_ckpt,
        "calibrated_threshold": ckpt_meta.get("calibrated_threshold") if ckpt_meta else None,
        "objective1_status": "ready" if ckpt_available else "missing_weights",
        "objective2_status": Objective2Adapter.get_status()["status"],
        "objective3_status": "ready"
    })

@api_bp.route("/models", methods=["GET"])
def get_models():
    seqc2_ckpt_exists = (CHECKPOINTS_DIR / "seqc2_best.pt").exists()
    return jsonify({
        "models": [
            {
                "id": "seqc2_trained_fusion",
                "name": "SEQC2 Gold-Standard Dual-Stream (6-layer, Calibrated)",
                "arch": "fusion",
                "objective": 1,
                "transformer_layers": 6,
                "attention_heads": 8,
                "fusion_heads": 4,
                "input_pileup_shape": [5, 64, 21],
                "input_context_length": 301,
                "calibrated_threshold": 0.9726,
                "checkpoint_path": str(CHECKPOINTS_DIR / "seqc2_best.pt"),
                "status": "production_ready" if seqc2_ckpt_exists else "trainable",
                "training_dataset": "SEQC2 (HCC1395) Gold-Standard WGS Truth Set",
                "val_metrics": {
                    "precision": 1.0,
                    "recall": 0.9967,
                    "f1": 0.9983,
                    "low_vaf_recall": 0.9231,
                    "high_vaf_recall": 1.0
                }
            },
            {
                "id": "dual_stream_fusion",
                "name": "ExplainSomatic Dual-Stream CNN-Transformer (Baseline Checkpoint)",
                "arch": "fusion",
                "objective": 1,
                "transformer_layers": 6,
                "attention_heads": 8,
                "fusion_heads": 4,
                "input_pileup_shape": [5, 64, 21],
                "input_context_length": 301,
                "calibrated_threshold": 0.4485,
                "status": "production_ready"
            },
            {
                "id": "cnn_only_baseline",
                "name": "Stream A: CNN Pileup Baseline (Ablation)",
                "arch": "cnn_only",
                "objective": 1,
                "status": "ablation_only"
            },
            {
                "id": "transformer_only_baseline",
                "name": "Stream B: Transformer Context Baseline (Ablation)",
                "arch": "transformer_only",
                "objective": 1,
                "status": "ablation_only"
            },
            {
                "id": "objective2_tumour_only",
                "name": "Objective 2: Tumour-Only Low-VAF Model",
                "arch": "reserved",
                "objective": 2,
                "status": "not_configured"
            }
        ]
    })

# --- Datasets ---

@api_bp.route("/datasets", methods=["GET"])
def get_datasets():
    return jsonify(DatasetService.get_datasets_matrix())

@api_bp.route("/datasets/cosmic/signatures", methods=["GET"])
def get_cosmic_signatures():
    return jsonify(COSMICSignatureService.get_catalog())

@api_bp.route("/datasets/gnomad/filter", methods=["POST"])
def filter_gnomad():
    data = request.get_json() or {}
    chrom = data.get("chrom", "chr1")
    pos = int(data.get("pos", 1004726))
    ref = data.get("ref", "G")
    alt = data.get("alt", "A")
    threshold = float(data.get("threshold", 0.001))
    return jsonify(GnomadFilterService.filter_variant(chrom, pos, ref, alt, threshold=threshold))

@api_bp.route("/datasets/tcga/cohorts", methods=["GET"])
def get_tcga_cohorts():
    return jsonify(TCGAEvaluationService.get_cohorts())

@api_bp.route("/objectives", methods=["GET"])
def get_objectives():
    return jsonify({
        "objectives": [
            {
                "id": "objective_1",
                "title": "Objective 1: Dual-stream CNN + Transformer Fusion",
                "status": "completed",
                "description": "DeepVariant-style CNN local pileup encoder fused via cross-attention with +-150bp sequence context Transformer.",
                "verified_layers": 6,
                "decision_threshold": 0.4485
            },
            {
                "id": "objective_2",
                "title": "Objective 2: Tumour-only & Low-VAF Somatic Mutation Calling",
                "status": "not_configured",
                "description": "Reserved interface for tumour-only mutation detection, gnomAD South Asian population frequency filtering, and sub-5% VAF candidate recovery.",
                "details": Objective2Adapter.get_status()
            },
            {
                "id": "objective_3",
                "title": "Objective 3: Explainable Clinical Genomics Reporting",
                "status": "completed",
                "description": "Deterministic reporting layer generating Grad-CAM pileup heatmaps, cross-attention sequence profiles, ClinVar annotations, and clinician reports."
            }
        ]
    })

@api_bp.route("/objectives/objective2/status", methods=["GET"])
def get_objective2_status():
    return jsonify(Objective2Adapter.get_status())

# --- Checkpoints ---

@api_bp.route("/checkpoints", methods=["GET"])
def list_checkpoints():
    checkpoints = []
    if os.path.exists(CHECKPOINTS_DIR):
        for f in os.listdir(CHECKPOINTS_DIR):
            full = CHECKPOINTS_DIR / f
            if full.is_file() and (f.endswith(".pt") or f.endswith(".zip") or f.endswith(".ckpt")):
                try:
                    meta = CheckpointService.inspect_checkpoint_metadata(str(full))
                except Exception as e:
                    meta = {"loadable": False, "error": str(e)}
                checkpoints.append({
                    "filename": f,
                    "path": str(full),
                    "file_size": full.stat().st_size,
                    "metadata": meta
                })
    return jsonify({"checkpoints": checkpoints})

@api_bp.route("/checkpoints/inspect", methods=["POST"])
def inspect_checkpoint():
    data = request.get_json() or {}
    path = data.get("path", Config.DEFAULT_CHECKPOINT_PATH)
    arch = data.get("arch", "fusion")
    layers = int(data.get("transformer_layers", 6))

    if not os.path.exists(path):
        return jsonify({"error": f"File not found: {path}"}), 404

    compat = CheckpointService.verify_architecture_compatibility(path, arch=arch, transformer_layers=layers)
    archive_info = CheckpointService.inspect_archive(path) if zipfile_check(path) else None
    meta = CheckpointService.inspect_checkpoint_metadata(path)

    return jsonify({
        "path": path,
        "archive_info": archive_info,
        "metadata": meta,
        "compatibility": compat
    })

def zipfile_check(path):
    import zipfile
    return zipfile.is_zipfile(path)

# --- Analysis & Jobs ---

@api_bp.route("/dashboard", methods=["GET"])
def get_dashboard():
    metrics = JobRepository.get_dashboard_metrics()
    recent_jobs = JobRepository.list_jobs(limit=5)
    return jsonify({
        "metrics": metrics,
        "recent_jobs": recent_jobs
    })

@api_bp.route("/analysis", methods=["GET"])
def list_analyses():
    limit = int(request.args.get("limit", 50))
    offset = int(request.args.get("offset", 0))
    jobs = JobRepository.list_jobs(limit=limit, offset=offset)
    return jsonify({"jobs": jobs})

@api_bp.route("/analysis", methods=["POST"])
def submit_analysis():
    # Supports multipart/form-data with file uploads or JSON configuration
    config = {}
    uploaded_files_info = []

    if request.is_json:
        config = request.get_json() or {}
    else:
        # Form data
        for k, v in request.form.items():
            config[k] = v

        # Process uploaded files
        for key in ["bam_file", "fasta_file", "bed_file", "candidates_file"]:
            if key in request.files:
                file = request.files[key]
                if file and file.filename:
                    safe_name = secure_filename(file.filename)
                    dest_dir = UPLOADS_DIR / "temp"
                    dest_dir.mkdir(parents=True, exist_ok=True)
                    dest_path = dest_dir / safe_name
                    file.save(dest_path)
                    file_size = dest_path.stat().st_size
                    sha256 = CheckpointService.calculate_sha256(str(dest_path))

                    file_type = "bam" if key == "bam_file" else ("fasta" if key == "fasta_file" else "bed")
                    uploaded_files_info.append({
                        "file_type": file_type,
                        "original_filename": file.filename,
                        "stored_path": str(dest_path),
                        "file_size": file_size,
                        "sha256": sha256
                    })

    try:
        job_id = JobService.submit_analysis(config, uploaded_files_info)
        return jsonify({
            "job_id": job_id,
            "status": "queued",
            "message": "Analysis submitted and queued successfully"
        }), 201
    except Exception as e:
        logger.exception("Failed to submit analysis: %s", e)
        return jsonify({"error": str(e)}), 400

@api_bp.route("/analysis/<job_id>", methods=["GET"])
def get_analysis_status(job_id):
    job = JobRepository.get_job(job_id)
    if not job:
        return jsonify({"error": f"Job {job_id} not found"}), 404
    stages = JobRepository.get_job_stages(job_id)
    input_files = JobRepository.get_input_files(job_id)
    return jsonify({
        "job": job,
        "stages": stages,
        "input_files": input_files
    })

@api_bp.route("/analysis/<job_id>/cancel", methods=["POST"])
def cancel_analysis(job_id):
    success = JobService.cancel_job(job_id)
    if not success:
        return jsonify({"error": "Cannot cancel completed or non-existent job"}), 400
    return jsonify({"message": f"Job {job_id} cancelled successfully"})

@api_bp.route("/analysis/<job_id>/results", methods=["GET"])
def get_analysis_results(job_id):
    job = JobRepository.get_job(job_id)
    if not job:
        return jsonify({"error": f"Job {job_id} not found"}), 404
    variants = JobRepository.get_variants(job_id, limit=200)
    artifacts = JobRepository.get_artifacts(job_id)
    return jsonify({
        "job_id": job_id,
        "status": job["status"],
        "summary": job.get("summary"),
        "variants": variants,
        "artifacts": artifacts
    })

@api_bp.route("/analysis/<job_id>/variants", methods=["GET"])
def get_variants_list(job_id):
    chrom = request.args.get("chrom")
    min_vaf = float(request.args.get("min_vaf")) if request.args.get("min_vaf") else None
    max_vaf = float(request.args.get("max_vaf")) if request.args.get("max_vaf") else None
    is_call = request.args.get("is_variant_call")
    is_call_bool = (is_call.lower() == "true") if is_call else None
    is_low_vaf = request.args.get("is_low_vaf")
    is_low_vaf_bool = (is_low_vaf.lower() == "true") if is_low_vaf else None
    limit = int(request.args.get("limit", 100))
    offset = int(request.args.get("offset", 0))

    results = JobRepository.get_variants(
        job_id=job_id,
        chrom=chrom,
        min_vaf=min_vaf,
        max_vaf=max_vaf,
        is_variant_call=is_call_bool,
        is_low_vaf=is_low_vaf_bool,
        limit=limit,
        offset=offset
    )
    return jsonify(results)

@api_bp.route("/analysis/<job_id>/variants/<path:variant_key>", methods=["GET"])
def get_variant_detail(job_id, variant_key):
    variant = JobRepository.get_variant_detail(job_id, variant_key)
    if not variant:
        return jsonify({"error": f"Variant {variant_key} not found for job {job_id}"}), 404
    return jsonify(variant)

@api_bp.route("/analysis/<job_id>/explanations/<path:variant_key>", methods=["GET"])
def get_variant_explanation(job_id, variant_key):
    explanation = JobRepository.get_explanation(job_id, variant_key)
    if not explanation:
        return jsonify({"error": f"Explanation not found for {variant_key}"}), 404
    return jsonify(explanation)

@api_bp.route("/analysis/<job_id>/annotations", methods=["GET"])
def get_job_annotations(job_id):
    variants = JobRepository.get_variants(job_id, limit=200).get("items", [])
    annotations = []
    for v in variants:
        detail = JobRepository.get_variant_detail(job_id, v["variant_key"])
        if detail and detail.get("annotation"):
            annotations.append({
                "variant_key": v["variant_key"],
                "chrom": v["chrom"],
                "pos": v["pos_1based"],
                "ref": v["ref"],
                "alt": v["alt"],
                "annotation": detail["annotation"]
            })
    return jsonify({"annotations": annotations})

@api_bp.route("/analysis/<job_id>/report", methods=["GET"])
def get_job_report(job_id):
    format_req = request.args.get("format", "json")
    if format_req == "html":
        html = ReportService.generate_job_report_html(job_id)
        return html, 200, {"Content-Type": "text/html; charset=utf-8"}
    else:
        job = JobRepository.get_job(job_id)
        variants = JobRepository.get_variants(job_id, limit=500)
        return jsonify({
            "job": job,
            "variants": variants
        })

@api_bp.route("/analysis/<job_id>/report/download", methods=["GET"])
def download_job_report(job_id):
    report_file = OUTPUTS_DIR / job_id / "report.html"
    if not report_file.exists():
        # Generate on the fly
        ReportService.save_and_register_report(job_id)
    return send_file(
        report_file,
        as_attachment=True,
        download_name=f"ExplainSomatic_Report_{job_id[:8]}.html"
    )

@api_bp.route("/analysis/<job_id>/artifacts", methods=["GET"])
def get_job_artifacts(job_id):
    artifacts = JobRepository.get_artifacts(job_id)
    return jsonify({"artifacts": artifacts})

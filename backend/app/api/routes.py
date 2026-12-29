import os
import shutil
import importlib.util
import logging
from pathlib import Path
from flask import Blueprint, request, jsonify, send_file, current_app
from werkzeug.utils import secure_filename

from backend.app.config import Config, UPLOADS_DIR, CHECKPOINTS_DIR, OUTPUTS_DIR
from backend.app.repositories.job_repository import JobRepository
from backend.app.services.annotation_service import AnnotationService
from backend.app.services.bam_service import BamService, PurePythonBamReader, PurePythonFastaReader
from backend.app.services.checkpoint_service import CheckpointService
from backend.app.services.job_service import JobService
from backend.app.services.objective2_adapter import Objective2Adapter
from backend.app.services.report_service import ReportService
from backend.app.services.dataset_service import DatasetService
from backend.app.services.cosmic_service import COSMICSignatureService
from backend.app.services.gnomad_service import GnomadFilterService
from backend.app.services.tcga_service import TCGAEvaluationService

HAS_NATIVE_PYSAM = importlib.util.find_spec("pysam") is not None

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
        "pysam_native": HAS_NATIVE_PYSAM,
        "pysam_backend": "native" if HAS_NATIVE_PYSAM else "pure_python_bgzf",
        "checkpoint_available": ckpt_available,
        "checkpoint_path": default_ckpt,
        "calibrated_threshold": ckpt_meta.get("calibrated_threshold") if ckpt_meta else None,
        "default_job_id": "seqc2-hcc1395-chr21-test200",
        "clinvar_health": AnnotationService.check_clinvar_health(),
        "objective1_status": "ready" if ckpt_available else "missing_weights",
        "objective3_status": "ready"
    })

@api_bp.route("/models", methods=["GET"])
def get_models():
    default_ckpt_exists = os.path.exists(Config.DEFAULT_CHECKPOINT_PATH)
    ckpt_meta = CheckpointService.inspect_checkpoint_metadata(Config.DEFAULT_CHECKPOINT_PATH) if default_ckpt_exists else {}
    return jsonify({
        "models": [
            {
                "id": "dual_stream_fusion",
                "name": "ExplainSomatic Dual-Stream CNN-Transformer (best.pt)",
                "arch": "fusion",
                "objective": 1,
                "transformer_layers": 6,
                "attention_heads": 8,
                "fusion_heads": 4,
                "input_pileup_shape": [5, 64, 21],
                "input_context_length": 301,
                "calibrated_threshold": round(ckpt_meta.get("calibrated_threshold", 0.4485), 4),
                "checkpoint_path": Config.DEFAULT_CHECKPOINT_PATH,
                "training_dataset": "SEQC2 (HCC1395) chr21 pilot",
                "val_metrics": ckpt_meta.get("val_metrics", {}),
                "status": "production_ready" if default_ckpt_exists else "missing_weights"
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

@api_bp.route("/datasets/gnomad/filter", methods=["GET", "POST"])
def filter_gnomad():
    if request.method == "GET":
        chrom = request.args.get("chrom")
        pos = request.args.get("pos", type=int)
        ref = request.args.get("ref")
        alt = request.args.get("alt")
        if chrom and pos is not None and ref and alt:
            threshold = request.args.get("threshold", default=0.001, type=float)
            allow_network = request.args.get("offline", "false").lower() not in ("1", "true", "yes")
            refresh = request.args.get("refresh", "false").lower() in ("1", "true", "yes")
            return jsonify(
                GnomadFilterService.lookup_variant(
                    chrom=chrom,
                    pos=pos,
                    ref=ref,
                    alt=alt,
                    threshold=threshold,
                    allow_network=allow_network,
                    refresh=refresh,
                )
            )
        return jsonify(GnomadFilterService.get_status())

    data = request.get_json(silent=True) or {}
    if "job_id" in data:
        threshold = float(data.get("threshold", 0.001))
        allow_network = not bool(data.get("offline", False))
        refresh = bool(data.get("refresh", False))
        result = GnomadFilterService.filter_job_candidates(
            job_id=str(data["job_id"]),
            threshold=threshold,
            allow_network=allow_network,
            refresh=refresh,
        )
        if "error" in result and result["error"] == "Job not found":
            return jsonify(result), 404
        return jsonify(result)

    chrom = data.get("chrom")
    pos = data.get("pos")
    ref = data.get("ref")
    alt = data.get("alt")
    if chrom and pos is not None and ref and alt:
        threshold = float(data.get("threshold", 0.001))
        allow_network = not bool(data.get("offline", False))
        refresh = bool(data.get("refresh", False))
        return jsonify(
            GnomadFilterService.lookup_variant(
                chrom=str(chrom),
                pos=int(pos),
                ref=str(ref),
                alt=str(alt),
                threshold=threshold,
                allow_network=allow_network,
                refresh=refresh,
            )
        )
    return jsonify(GnomadFilterService.get_status())


@api_bp.route("/datasets/gnomad/job/<job_id>", methods=["GET"])
def filter_gnomad_for_job(job_id: str):
    threshold = request.args.get("threshold", default=0.001, type=float)
    allow_network = request.args.get("offline", "false").lower() not in ("1", "true", "yes")
    refresh = request.args.get("refresh", "false").lower() in ("1", "true", "yes")
    max_live_batches = request.args.get("max_batches", default=2, type=int)
    result = GnomadFilterService.filter_job_candidates(
        job_id=job_id,
        threshold=threshold,
        allow_network=allow_network,
        refresh=refresh,
        max_live_batches=max_live_batches,
    )
    if "error" in result and result["error"] == "Job not found":
        return jsonify(result), 404
    return jsonify(result)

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
                "id": "objective_3",
                "title": "Objective 3: Explainable Clinical Genomics Reporting",
                "status": "completed",
                "description": "Deterministic reporting layer generating Grad-CAM pileup heatmaps, cross-attention sequence profiles, ClinVar/gnomAD annotations, and HTML reports."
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
                    compat = CheckpointService.verify_architecture_compatibility(str(full), arch="fusion", transformer_layers=6)
                    if isinstance(meta, dict):
                        meta["total_model_parameters"] = compat.get("total_model_parameters")
                        meta["compatible"] = compat.get("compatible")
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


@api_bp.route("/analysis/<job_id>", methods=["DELETE"])
def delete_analysis(job_id):
    if job_id == "seqc2-hcc1395-chr21-test200":
        return jsonify({"error": "Cannot delete the default SEQC2 chr21 benchmark job"}), 400
    deleted = JobRepository.delete_job(job_id)
    if not deleted:
        return jsonify({"error": f"Job {job_id} not found"}), 404
    out_dir = OUTPUTS_DIR / job_id
    if out_dir.exists():
        shutil.rmtree(out_dir, ignore_errors=True)
    return jsonify({"message": f"Job {job_id} deleted successfully"})

@api_bp.route("/analysis/<job_id>/results", methods=["GET"])
def get_analysis_results(job_id):
    job = JobRepository.get_job(job_id)
    if not job:
        return jsonify({"error": f"Job {job_id} not found"}), 404
    variants = JobRepository.get_variants(job_id, limit=500)
    artifacts = JobRepository.get_artifacts(job_id)
    truth_metrics = JobRepository.compute_truth_metrics(job_id)
    return jsonify({
        "job_id": job_id,
        "status": job["status"],
        "config": job.get("config", {}),
        "summary": job.get("summary"),
        "truth_metrics": truth_metrics,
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
    limit = int(request.args.get("limit", 250))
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
    results["truth_metrics"] = JobRepository.compute_truth_metrics(job_id)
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
    variants = JobRepository.get_variants(job_id, limit=250).get("items", [])
    clinvar_health = AnnotationService.check_clinvar_health()
    gnomad_res = GnomadFilterService.filter_job_candidates(
        job_id=job_id, threshold=0.001, allow_network=False
    )
    gnomad_by_key = {
        c["variant_key"]: c for c in gnomad_res.get("candidates", [])
    }

    annotations = []
    for v in variants:
        detail = JobRepository.get_variant_detail(job_id, v["variant_key"])
        raw_ann = detail.get("annotation") if detail else None
        raw_sources = raw_ann.get("sources", []) if raw_ann else []
        clinvar_src = next(
            (s for s in raw_sources if "clinvar" in (s.get("source") or "").lower()),
            None,
        )
        g_info = gnomad_by_key.get(v["variant_key"], {})
        is_clin_flagged = bool(clinvar_src and clinvar_src.get("found"))
        is_germ_flagged = g_info.get("filter_status") == "Flagged germline"

        if is_clin_flagged:
            flag_label = "ClinVar Match"
        elif is_germ_flagged:
            flag_label = "Germline (gnomAD)"
        elif v.get("is_variant_call"):
            flag_label = "Somatic Call"
        else:
            flag_label = "None"

        annotations.append({
            "variant_key": v["variant_key"],
            "chrom": v["chrom"],
            "pos": v["pos_1based"],
            "ref": v["ref"],
            "alt": v["alt"],
            "clinvar": {
                "found": bool(clinvar_src and clinvar_src.get("found")),
                "summary": (
                    clinvar_src.get("summary")
                    if (clinvar_src and clinvar_src.get("found"))
                    else clinvar_health["status_text"]
                ),
            },
            "population_af": {
                "af_sas": g_info.get("af_sas"),
                "af_global": g_info.get("af_global"),
                "rsid": g_info.get("rsid"),
                "filter_status": g_info.get("filter_status", "not found / unavailable"),
            },
            "flag": flag_label,
            "annotation": raw_ann,
        })
    return jsonify({"clinvar_health": clinvar_health, "annotations": annotations})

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


# --- BAM Inspection & Mini Demo BAM Runner ---

@api_bp.route("/bam/demo", methods=["GET"])
def get_demo_bam_info():
    bam_path, fasta_path = BamService.ensure_demo_bam_files()
    bam_reader = PurePythonBamReader(str(bam_path))
    fasta_reader = PurePythonFastaReader(str(fasta_path))
    summary = bam_reader.inspect_summary(max_preview_reads=40)
    candidates = bam_reader.scan_candidates(fasta_reader)
    return jsonify({
        "bam_filename": bam_path.name,
        "fasta_filename": fasta_path.name,
        "bam_size_bytes": bam_path.stat().st_size,
        "fasta_size_bytes": fasta_path.stat().st_size,
        "note": "Small synthetic binary BGZF BAM + FASTA on chr21 covering high-VAF (36%) and low-VAF (4.7%) test loci for live upload & PyTorch best.pt inference.",
        "summary": summary,
        "detected_candidates": candidates,
    })


@api_bp.route("/bam/demo/download/<file_type>", methods=["GET"])
def download_demo_bam_file(file_type: str):
    bam_path, fasta_path = BamService.ensure_demo_bam_files()
    if file_type == "bam":
        return send_file(bam_path, as_attachment=True, download_name=bam_path.name)
    if file_type in ("fasta", "fa"):
        return send_file(fasta_path, as_attachment=True, download_name=fasta_path.name)
    return jsonify({"error": "Invalid file type; expected 'bam' or 'fasta'."}), 400


@api_bp.route("/bam/demo/submit", methods=["POST"])
def submit_demo_bam_job():
    data = request.get_json(silent=True) or {}
    bam_path, fasta_path = BamService.ensure_demo_bam_files()
    run_dir = UPLOADS_DIR / "demo_runs"
    run_dir.mkdir(parents=True, exist_ok=True)
    bam_copy = run_dir / bam_path.name
    fasta_copy = run_dir / fasta_path.name
    shutil.copy2(bam_path, bam_copy)
    shutil.copy2(fasta_path, fasta_copy)

    uploaded_files = [
        {
            "file_type": "bam",
            "original_filename": bam_path.name,
            "stored_path": str(bam_copy),
            "file_size": bam_copy.stat().st_size,
            "sha256": CheckpointService.calculate_sha256(str(bam_copy)),
        },
        {
            "file_type": "fasta",
            "original_filename": fasta_path.name,
            "stored_path": str(fasta_copy),
            "file_size": fasta_copy.stat().st_size,
            "sha256": CheckpointService.calculate_sha256(str(fasta_copy)),
        },
    ]
    config = {
        "dataset_name": data.get("dataset_name", "Mini Demo BAM (chr21 synthetic)"),
        "genome_build": data.get("genome_build", "GRCh38"),
        "region": "chr21",
        "decision_threshold": float(data.get("decision_threshold", 0.4485)),
        "max_candidates": int(data.get("max_candidates", 50)),
        "device": data.get("device", "cpu"),
    }
    job_id = JobService.submit_analysis(config, uploaded_files)
    return jsonify({
        "job_id": job_id,
        "status": "queued",
        "message": "Mini demo BAM submitted to real 8-stage PyTorch pipeline.",
    }), 201


@api_bp.route("/bam/inspect", methods=["POST"])
def inspect_uploaded_bam():
    if "bam_file" in request.files and request.files["bam_file"].filename:
        f = request.files["bam_file"]
        safe_name = secure_filename(f.filename)
        temp_dir = UPLOADS_DIR / "inspect_temp"
        temp_dir.mkdir(parents=True, exist_ok=True)
        dest = temp_dir / safe_name
        f.save(dest)
        reader = PurePythonBamReader(str(dest))
        return jsonify({"source": "uploaded_file", "summary": reader.inspect_summary(max_preview_reads=40)})

    data = request.get_json(silent=True) or {}
    job_id = data.get("job_id")
    if job_id:
        files = JobRepository.get_input_files(job_id)
        bam_file = next((x for x in files if x.get("file_type") in ("bam", "tumour_bam")), None)
        if bam_file and bam_file.get("stored_path") and os.path.exists(bam_file["stored_path"]):
            reader = PurePythonBamReader(bam_file["stored_path"])
            return jsonify({"source": "job_bam", "job_id": job_id, "summary": reader.inspect_summary(max_preview_reads=40)})

    bam_path, _ = BamService.ensure_demo_bam_files()
    reader = PurePythonBamReader(str(bam_path))
    return jsonify({"source": "demo_mini_bam", "summary": reader.inspect_summary(max_preview_reads=40)})


@api_bp.route("/analysis/<job_id>/bam-reads", methods=["GET"])
def get_job_locus_bam_reads(job_id: str):
    chrom = request.args.get("chrom", "chr21")
    pos_1based = request.args.get("pos_1based", type=int)
    ref_base = request.args.get("ref", default="A").upper()
    if pos_1based is None:
        return jsonify({"error": "pos_1based query parameter is required"}), 400

    input_files = JobRepository.get_input_files(job_id)
    bam_entry = next((x for x in input_files if x.get("file_type") in ("bam", "tumour_bam")), None)
    fa_entry = next((x for x in input_files if x.get("file_type") in ("fasta", "reference_fasta")), None)

    has_bam = bool(bam_entry and bam_entry.get("stored_path") and os.path.exists(bam_entry["stored_path"]))
    has_fa = bool(fa_entry and fa_entry.get("stored_path") and os.path.exists(fa_entry["stored_path"]))

    if not (has_bam and has_fa):
        return jsonify({
            "bam_available": False,
            "job_id": job_id,
            "message": "Raw BAM alignment file is not stored locally for this precomputed run. Use the mini demo BAM runner or upload a small BAM to inspect raw read alignments.",
        })

    bam_reader = PurePythonBamReader(bam_entry["stored_path"])
    fasta_reader = PurePythonFastaReader(fa_entry["stored_path"])
    ev = bam_reader.extract_site_evidence(fasta_reader, chrom, pos_1based - 1, ref_base)
    return jsonify({
        "bam_available": True,
        "job_id": job_id,
        "bam_filename": os.path.basename(bam_entry["stored_path"]),
        "chrom": chrom,
        "pos_1based": pos_1based,
        "ref": ref_base,
        "alt": ev["alt_base"],
        "depth": ev["depth"],
        "alt_count": ev["alt_count"],
        "ref_count": ev["ref_count"],
        "vaf": ev["vaf"],
        "ref_window_21bp": ev["ref_window_21bp"],
        "ctx_seq_301bp": ev["ctx_seq_301bp"],
        "reads": ev["reads"][:32],
        "channel0_preview": ev["channel0_preview"][:24],
    })

import os
import sys
import uuid
import importlib.util
import logging
from datetime import datetime, timezone
from concurrent.futures import ThreadPoolExecutor

from backend.app.config import Config, CORE_DIR
from backend.app.repositories.job_repository import JobRepository
from backend.app.services.annotation_service import AnnotationService
from backend.app.services.bam_service import PurePythonBamReader, PurePythonFastaReader
from backend.app.services.checkpoint_service import CheckpointService
from backend.app.services.objective1_adapter import Objective1Adapter
from backend.app.services.objective3_adapter import Objective3Adapter
from backend.app.services.report_service import ReportService

logger = logging.getLogger(__name__)


class JobService:
    _executor = ThreadPoolExecutor(max_workers=3, thread_name_prefix="analysis_worker_")

    @staticmethod
    def has_native_pysam() -> bool:
        return importlib.util.find_spec("pysam") is not None

    @classmethod
    def submit_analysis(cls, config: dict, uploaded_files: list) -> str:
        """
        Validates live analysis prerequisites (BAM + FASTA uploaded),
        creates a persistent analysis job in SQLite, and submits it to the worker pool.
        Uses native pysam on Linux/WSL or PurePythonBamReader (BGZF) on Windows.
        """
        bam_entry = next((f for f in uploaded_files if f.get("file_type") in ["bam", "tumour_bam"]), None)
        ref_entry = next((f for f in uploaded_files if f.get("file_type") in ["fasta", "reference_fasta"]), None)

        if not bam_entry or not bam_entry.get("stored_path") or not os.path.exists(bam_entry["stored_path"]):
            raise ValueError("A valid Tumour BAM/CRAM alignment file is required for live analysis.")
        if not ref_entry or not ref_entry.get("stored_path") or not os.path.exists(ref_entry["stored_path"]):
            raise ValueError("A valid Reference Genome FASTA file is required for live analysis.")

        job_id = str(uuid.uuid4())

        ckpt_path = config.get("checkpoint_path", Config.DEFAULT_CHECKPOINT_PATH)
        analysis_config = {
            "dataset_name": config.get("dataset_name", bam_entry.get("original_filename", "Uploaded Tumour BAM")),
            "checkpoint_path": ckpt_path,
            "checkpoint_name": os.path.basename(ckpt_path),
            "genome_build": config.get("genome_build", Config.DEFAULT_GENOME_BUILD),
            "region": config.get("region", "chr21"),
            "decision_threshold": float(config.get("decision_threshold", 0.4485)),
            "device": config.get("device", "cpu"),
            "max_candidates": int(config.get("max_candidates", 200)),
            "offline": bool(config.get("offline", True)),
            "created_at": datetime.now(timezone.utc).isoformat()
        }

        if os.path.exists(ckpt_path):
            analysis_config["checkpoint_sha256"] = CheckpointService.calculate_sha256(ckpt_path)
        else:
            analysis_config["checkpoint_sha256"] = "unverified"

        JobRepository.create_job(job_id, analysis_config)

        for f in uploaded_files:
            JobRepository.add_input_file(
                job_id=job_id,
                file_type=f.get("file_type", "unknown"),
                original_filename=f.get("original_filename", "unnamed"),
                stored_path=f.get("stored_path", ""),
                file_size=f.get("file_size", 0),
                sha256=f.get("sha256")
            )

        cls._executor.submit(cls._execute_job_pipeline, job_id)
        logger.info("Submitted analysis job %s to worker pool", job_id)
        return job_id

    @classmethod
    def _execute_job_pipeline(cls, job_id: str):
        """Worker thread executing the 8-stage somatic analysis pipeline on real BAM/FASTA inputs."""
        logger.info("Starting execution for job %s", job_id)
        total_stages = 8
        ctx = None

        try:
            job = JobRepository.get_job(job_id)
            if not job:
                return
            config = job.get("config", {})

            # STAGE 1: Validating inputs
            JobRepository.update_job_stage(
                job_id, "Validating inputs",
                message="Validating input BAM, reference FASTA, and candidate files",
                current_step=1, total_steps=total_stages
            )
            if cls._is_cancelled(job_id):
                return

            input_files = JobRepository.get_input_files(job_id)
            bam_path = next((f["stored_path"] for f in input_files if f["file_type"] in ["bam", "tumour_bam"]), None)
            ref_path = next((f["stored_path"] for f in input_files if f["file_type"] in ["fasta", "reference_fasta"]), None)
            bed_path = next((f["stored_path"] for f in input_files if f["file_type"] in ["bed", "vcf", "candidates"]), None)

            if not bam_path or not os.path.exists(bam_path):
                raise FileNotFoundError(f"BAM file missing: {bam_path}")
            if not ref_path or not os.path.exists(ref_path):
                raise FileNotFoundError(f"Reference FASTA file missing: {ref_path}")

            # STAGE 2: Generating candidates
            JobRepository.update_job_stage(
                job_id, "Generating candidates",
                message="Scanning alignment for candidate SNV loci",
                current_step=2, total_steps=total_stages
            )
            if cls._is_cancelled(job_id):
                return

            use_native_pysam = cls.has_native_pysam()
            if use_native_pysam and not os.path.exists(bam_path + ".bai"):
                import pysam
                pysam.index(bam_path)
            py_bam = None
            py_fasta = None
            candidate_sites = []

            if bed_path and os.path.exists(bed_path):
                with open(bed_path, "r", encoding="utf-8", errors="ignore") as f:
                    for line in f:
                        parts = line.strip().split()
                        if len(parts) >= 3 and not parts[0].startswith("#") and parts[0] != "chrom":
                            chrom = parts[0]
                            try:
                                pos = int(parts[1])
                                ref_b = parts[2].upper() if len(parts) > 2 and parts[2].upper() in "ACGT" else "N"
                                if ref_b in "ACGT":
                                    candidate_sites.append((chrom, pos, ref_b))
                            except ValueError:
                                continue
            elif use_native_pysam:
                if str(CORE_DIR) not in sys.path:
                    sys.path.insert(0, str(CORE_DIR))
                import candidate_generation
                region = config.get("region", "chr21")
                cands = candidate_generation.generate_candidates(
                    bam_path, ref_path, region=region, min_alt_reads=2, min_alt_frac=0.01, min_depth=8
                )
                candidate_sites = [(c[0], c[1], c[2]) for c in cands]
            else:
                py_bam = PurePythonBamReader(bam_path)
                py_fasta = PurePythonFastaReader(ref_path)
                region_req = config.get("region")
                cands = py_bam.scan_candidates(
                    py_fasta,
                    region=region_req if (region_req and any(r[0] == region_req for r in py_bam.references)) else None,
                    min_alt_reads=2,
                    min_alt_frac=0.01,
                    min_depth=8,
                )
                candidate_sites = [(c["chrom"], c["pos_0based"], c["ref"]) for c in cands]

            if not candidate_sites:
                raise ValueError("No candidate SNV sites found in the supplied region/BED file.")

            max_cand = int(config.get("max_candidates", 200))
            candidate_sites = candidate_sites[:max_cand]

            # STAGE 3: Extracting features
            JobRepository.update_job_stage(
                job_id, "Extracting features",
                message=f"Extracting 5-channel pileup grids (64x21) and +-150bp context for {len(candidate_sites)} sites",
                current_step=3, total_steps=total_stages
            )
            if cls._is_cancelled(job_id):
                return

            # STAGE 4: Loading model
            ckpt_path = config.get("checkpoint_path", Config.DEFAULT_CHECKPOINT_PATH)
            device = config.get("device", "cpu")
            JobRepository.update_job_stage(
                job_id, "Loading model",
                message=f"Loading verified dual-stream CNN-Transformer from {os.path.basename(ckpt_path)}",
                current_step=4, total_steps=total_stages
            )
            if cls._is_cancelled(job_id):
                return

            variants_data = []
            retained_calls = 0
            low_vaf_count = 0

            if use_native_pysam:
                ctx = Objective3Adapter.load_pipeline_context(
                    ckpt_path=ckpt_path,
                    bam_path=bam_path,
                    ref_path=ref_path,
                    device=device
                )

                # STAGE 5: Running inference
                JobRepository.update_job_stage(
                    job_id, "Running inference",
                    message="Evaluating candidate sites against calibrated decision threshold",
                    current_step=5, total_steps=total_stages
                )

                for chrom, pos0, ref_base in candidate_sites:
                    if cls._is_cancelled(job_id):
                        Objective3Adapter.close_pipeline_context(ctx)
                        return

                    res = Objective3Adapter.process_candidate_site(
                        ctx=ctx,
                        chrom=chrom,
                        pos_0based=pos0,
                        ref_base=ref_base,
                        genome_build=config.get("genome_build", "GRCh38"),
                        render_html=False,
                        offline=bool(config.get("offline", True))
                    )

                    rep_d = res["report_data"]
                    explanation = res["explanation"]
                    annotation = res["annotation"]

                    v_record = {
                        "variant_key": rep_d.variant_key,
                        "chrom": rep_d.chrom,
                        "pos_1based": rep_d.pos_1based,
                        "ref": rep_d.ref,
                        "alt": rep_d.alt,
                        "depth": rep_d.depth,
                        "alt_count": rep_d.alt_count,
                        "vaf": rep_d.vaf,
                        "is_low_vaf": rep_d.is_low_vaf,
                        "probability": rep_d.probability,
                        "is_variant_call": rep_d.is_variant_call,
                        "decision_threshold": rep_d.decision_threshold,
                        "is_multiallelic": rep_d.is_multiallelic,
                        "truth_label": None,
                        "annotation_status": "flagged" if rep_d.any_clinically_flagged else "completed"
                    }
                    variants_data.append(v_record)

                    if rep_d.is_variant_call:
                        retained_calls += 1
                    if rep_d.is_low_vaf:
                        low_vaf_count += 1

                    JobRepository.save_explanation(
                        job_id=job_id,
                        variant_key=rep_d.variant_key,
                        explanation_dict=explanation.to_dict()
                    )
                    JobRepository.save_annotation(
                        job_id=job_id,
                        variant_key=rep_d.variant_key,
                        sources=annotation["sources"],
                        any_clinically_flagged=rep_d.any_clinically_flagged
                    )

                Objective3Adapter.close_pipeline_context(ctx)
                ctx = None
            else:
                if py_bam is None:
                    py_bam = PurePythonBamReader(bam_path)
                if py_fasta is None:
                    py_fasta = PurePythonFastaReader(ref_path)

                if str(CORE_DIR) not in sys.path:
                    sys.path.insert(0, str(CORE_DIR))
                import explain

                loaded_bundle = Objective1Adapter.get_loaded_model(
                    ckpt_path=ckpt_path,
                    arch="fusion",
                    transformer_layers=6,
                    device=device,
                )
                model = loaded_bundle["model"]
                threshold = float(config.get("decision_threshold") or loaded_bundle["threshold"] or 0.4485)

                # STAGE 5: Running inference
                JobRepository.update_job_stage(
                    job_id, "Running inference",
                    message=f"Scoring {len(candidate_sites)} BAM sites via best.pt (Pure-Python BGZF reader)",
                    current_step=5, total_steps=total_stages
                )

                for chrom, pos0, ref_base in candidate_sites:
                    if cls._is_cancelled(job_id):
                        return

                    ev = py_bam.extract_site_evidence(py_fasta, chrom, pos0, ref_base)
                    pileup_t = ev["pileup_tensor"]
                    ctx_t = ev["ctx_tokens"]

                    inf_res = Objective1Adapter.run_inference(model, pileup_t, ctx_t, device=device)
                    prob = float(inf_res["probabilities"][0])
                    is_call = prob >= threshold
                    pos_1based = pos0 + 1
                    alt_base = ev["alt_base"]
                    vaf = float(ev["vaf"])
                    is_low_vaf = vaf < 0.05
                    variant_key = f"{chrom}:{pos_1based}{ref_base}>{alt_base}"

                    explanation = explain.explain_call(
                        model,
                        pileup_t.unsqueeze(0) if pileup_t.dim() == 3 else pileup_t,
                        ctx_t.unsqueeze(0) if ctx_t.dim() == 1 else ctx_t,
                    )

                    annotation = AnnotationService.annotate_variant(
                        chrom=chrom,
                        pos_1based=pos_1based,
                        ref=ref_base,
                        alt=alt_base,
                        genome_build=config.get("genome_build", "GRCh38"),
                        offline=bool(config.get("offline", True)),
                    )
                    any_flagged = bool(annotation.get("any_clinically_flagged", False))

                    v_record = {
                        "variant_key": variant_key,
                        "chrom": chrom,
                        "pos_1based": pos_1based,
                        "ref": ref_base,
                        "alt": alt_base,
                        "depth": ev["depth"],
                        "alt_count": ev["alt_count"],
                        "vaf": vaf,
                        "is_low_vaf": is_low_vaf,
                        "probability": prob,
                        "is_variant_call": is_call,
                        "decision_threshold": threshold,
                        "is_multiallelic": ev["is_multiallelic"],
                        "truth_label": None,
                        "annotation_status": "flagged" if any_flagged else "completed",
                    }
                    variants_data.append(v_record)
                    if is_call:
                        retained_calls += 1
                    if is_low_vaf:
                        low_vaf_count += 1

                    JobRepository.save_explanation(
                        job_id=job_id,
                        variant_key=variant_key,
                        explanation_dict=explanation.to_dict(),
                    )
                    JobRepository.save_annotation(
                        job_id=job_id,
                        variant_key=variant_key,
                        sources=annotation["sources"],
                        any_clinically_flagged=any_flagged,
                    )

            JobRepository.save_variants(job_id, variants_data)

            # STAGE 6: Generating explanations
            JobRepository.update_job_stage(
                job_id, "Generating explanations",
                message="Grad-CAM pileup heatmaps and sequence cross-attention profiles saved",
                current_step=6, total_steps=total_stages
            )

            # STAGE 7: Annotating variants
            JobRepository.update_job_stage(
                job_id, "Annotating variants",
                message="Completed variant annotation checks",
                current_step=7, total_steps=total_stages
            )

            # STAGE 8: Generating report
            JobRepository.update_job_stage(
                job_id, "Generating report",
                message="Rendering clinical research HTML report",
                current_step=8, total_steps=total_stages
            )
            report_path = ReportService.save_and_register_report(job_id)

            summary = {
                "dataset_name": config.get("dataset_name", "Uploaded Tumour BAM"),
                "checkpoint_name": config.get("checkpoint_name", os.path.basename(ckpt_path)),
                "total_candidates": len(candidate_sites),
                "retained_calls": retained_calls,
                "low_vaf_candidates": low_vaf_count,
                "report_artifact": report_path,
                "model_architecture": "dual_stream_cnn_transformer",
                "calibrated_threshold": float(config.get("decision_threshold", 0.4485)),
                "completed_at": datetime.now(timezone.utc).isoformat()
            }
            JobRepository.complete_job(job_id, summary)
            logger.info("Successfully completed analysis job %s", job_id)

        except Exception as e:
            if ctx is not None:
                try:
                    Objective3Adapter.close_pipeline_context(ctx)
                except Exception:
                    pass
            logger.exception("Error executing analysis job %s: %s", job_id, e)
            JobRepository.fail_job(job_id, str(e))

    @staticmethod
    def _is_cancelled(job_id: str) -> bool:
        job = JobRepository.get_job(job_id)
        return job and job.get("status") == "cancelled"

    @classmethod
    def cancel_job(cls, job_id: str) -> bool:
        job = JobRepository.get_job(job_id)
        if not job or job.get("status") in ["completed", "failed"]:
            return False
        from backend.app.models.database import get_db_connection
        conn = get_db_connection()
        cursor = conn.cursor()
        cursor.execute("UPDATE analysis_jobs SET status = 'cancelled' WHERE id = ?", (job_id,))
        conn.commit()
        conn.close()
        return True

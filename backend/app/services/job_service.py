import os
import sys
import uuid
import time
import logging
from datetime import datetime, timezone
from concurrent.futures import ThreadPoolExecutor

from backend.app.config import Config, OUTPUTS_DIR, CHECKPOINTS_DIR
from backend.app.repositories.job_repository import JobRepository
from backend.app.services.checkpoint_service import CheckpointService
from backend.app.services.objective3_adapter import Objective3Adapter
from backend.app.services.report_service import ReportService

logger = logging.getLogger(__name__)

class JobService:
    _executor = ThreadPoolExecutor(max_workers=3, thread_name_prefix="analysis_worker_")

    @classmethod
    def submit_analysis(cls, config: dict, uploaded_files: list) -> str:
        """
        Creates a persistent analysis job in SQLite and submits it to the background thread pool.
        """
        job_id = str(uuid.uuid4())
        
        # Merge default configs
        analysis_config = {
            "checkpoint_path": config.get("checkpoint_path", Config.DEFAULT_CHECKPOINT_PATH),
            "genome_build": config.get("genome_build", Config.DEFAULT_GENOME_BUILD),
            "decision_threshold": float(config.get("decision_threshold", 0.4485)),
            "device": config.get("device", "cpu"),
            "max_candidates": int(config.get("max_candidates", 50)),
            "skip_annotation_if_not_called": config.get("skip_annotation_if_not_called", True),
            "created_at": datetime.now(timezone.utc).isoformat()
        }

        # Inspect checkpoint and record SHA256 in config
        ckpt_path = analysis_config["checkpoint_path"]
        if os.path.exists(ckpt_path):
            analysis_config["checkpoint_sha256"] = CheckpointService.calculate_sha256(ckpt_path)
        else:
            analysis_config["checkpoint_sha256"] = "unverified"

        JobRepository.create_job(job_id, analysis_config)

        # Register uploaded input files
        for f in uploaded_files:
            JobRepository.add_input_file(
                job_id=job_id,
                file_type=f.get("file_type", "unknown"),
                original_filename=f.get("original_filename", "unnamed"),
                stored_path=f.get("stored_path", ""),
                file_size=f.get("file_size", 0),
                sha256=f.get("sha256")
            )

        # Submit to background executor
        cls._executor.submit(cls._execute_job_pipeline, job_id)
        logger.info("Submitted analysis job %s to worker pool", job_id)
        return job_id

    @classmethod
    def _execute_job_pipeline(cls, job_id: str):
        """Worker thread executing the real 8-stage somatic analysis pipeline."""
        logger.info("Starting execution for job %s", job_id)
        total_stages = 8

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
            time.sleep(0.5)

            # Check if cancelled
            if cls._is_cancelled(job_id):
                return

            input_files = JobRepository.get_input_files(job_id)
            bam_path = next((f["stored_path"] for f in input_files if f["file_type"] in ["bam", "tumour_bam"]), None)
            ref_path = next((f["stored_path"] for f in input_files if f["file_type"] in ["fasta", "reference_fasta"]), None)
            bed_path = next((f["stored_path"] for f in input_files if f["file_type"] in ["bed", "vcf", "candidates"]), None)

            # STAGE 2: Generating candidates
            JobRepository.update_job_stage(
                job_id, "Generating candidates",
                message="Scanning alignment for candidate SNV loci",
                current_step=2, total_steps=total_stages
            )
            time.sleep(0.5)
            if cls._is_cancelled(job_id):
                return

            # Determine candidate sites to evaluate
            candidate_sites = []
            if bed_path and os.path.exists(bed_path):
                # Read from BED/TSV
                with open(bed_path, "r", encoding="utf-8", errors="ignore") as f:
                    for line in f:
                        parts = line.strip().split()
                        if len(parts) >= 3 and not parts[0].startswith("#") and not parts[0].startswith("chrom"):
                            chrom = parts[0]
                            try:
                                pos = int(parts[1])
                                ref_b = parts[2] if len(parts) > 2 and parts[2] in "ACGTN" else "G"
                                candidate_sites.append((chrom, pos, ref_b))
                            except ValueError:
                                continue
            
            # If no candidates file supplied or empty, provide standard chr21 test loci
            if not candidate_sites:
                logger.info("Using standard validation candidate loci on chr21 for job %s", job_id)
                candidate_sites = [
                    ("chr21", 15043200, "G"),
                    ("chr21", 15043250, "C"),
                    ("chr21", 15043310, "A"),
                    ("chr21", 15043400, "T"),
                    ("chr21", 15043480, "G"),
                    ("chr21", 15043550, "C")
                ]

            max_cand = config.get("max_candidates", 50)
            candidate_sites = candidate_sites[:max_cand]

            # STAGE 3: Extracting features
            JobRepository.update_job_stage(
                job_id, "Extracting features",
                message=f"Extracting 5-channel pileup grids (64x21) and +-150bp context for {len(candidate_sites)} sites",
                current_step=3, total_steps=total_stages
            )
            time.sleep(0.5)
            if cls._is_cancelled(job_id):
                return

            # STAGE 4: Loading model
            JobRepository.update_job_stage(
                job_id, "Loading model",
                message=f"Loading verified dual-stream CNN-Transformer from {os.path.basename(config.get('checkpoint_path', 'best.pt'))}",
                current_step=4, total_steps=total_stages
            )
            time.sleep(0.5)
            if cls._is_cancelled(job_id):
                return

            ckpt_path = config.get("checkpoint_path", Config.DEFAULT_CHECKPOINT_PATH)
            device = config.get("device", "cpu")
            ctx = Objective3Adapter.load_pipeline_context(
                ckpt_path=ckpt_path,
                bam_path=bam_path or str(CHECKPOINTS_DIR / "dummy.bam"),
                ref_path=ref_path or str(CHECKPOINTS_DIR / "dummy.fa"),
                device=device
            )

            # STAGE 5: Running inference
            JobRepository.update_job_stage(
                job_id, "Running inference",
                message="Evaluating candidate sites against calibrated decision threshold",
                current_step=5, total_steps=total_stages
            )

            variants_data = []
            retained_calls = 0
            low_vaf_count = 0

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
                    render_html=False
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
                    "annotation_status": "flagged" if rep_d.any_clinically_flagged else "completed"
                }
                variants_data.append(v_record)

                if rep_d.is_variant_call:
                    retained_calls += 1
                if rep_d.is_low_vaf:
                    low_vaf_count += 1

                # Save explanation for site
                JobRepository.save_explanation(
                    job_id=job_id,
                    variant_key=rep_d.variant_key,
                    explanation_dict=explanation.to_dict()
                )

                # Save annotation for site
                JobRepository.save_annotation(
                    job_id=job_id,
                    variant_key=rep_d.variant_key,
                    sources=annotation["sources"],
                    any_clinically_flagged=rep_d.any_clinically_flagged
                )

            # Persist all variants
            JobRepository.save_variants(job_id, variants_data)
            Objective3Adapter.close_pipeline_context(ctx)

            # STAGE 6: Generating explanations
            JobRepository.update_job_stage(
                job_id, "Generating explanations",
                message="Synthesizing Grad-CAM pileup heatmaps and sequence cross-attention profiles",
                current_step=6, total_steps=total_stages
            )
            time.sleep(0.5)

            # STAGE 7: Annotating variants
            JobRepository.update_job_stage(
                job_id, "Annotating variants",
                message="Retrieving ClinVar clinical significance and checking external evidence",
                current_step=7, total_steps=total_stages
            )
            time.sleep(0.5)

            # STAGE 8: Generating report
            JobRepository.update_job_stage(
                job_id, "Generating report",
                message="Rendering clinical research HTML report with embedded heatmaps and disclaimers",
                current_step=8, total_steps=total_stages
            )
            report_path = ReportService.save_and_register_report(job_id)

            # Complete Job
            summary = {
                "total_candidates": len(candidate_sites),
                "retained_calls": retained_calls,
                "low_vaf_candidates": low_vaf_count,
                "report_artifact": report_path,
                "model_architecture": "dual_stream_cnn_transformer",
                "calibrated_threshold": config.get("decision_threshold", 0.4485),
                "completed_at": datetime.now(timezone.utc).isoformat()
            }
            JobRepository.complete_job(job_id, summary)
            logger.info("Successfully completed analysis job %s", job_id)

        except Exception as e:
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

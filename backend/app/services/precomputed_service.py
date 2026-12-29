import json
import logging
from datetime import datetime, timezone

from backend.app.config import DATA_DIR, OUTPUTS_DIR
from backend.app.models.database import get_db_connection
from backend.app.repositories.job_repository import JobRepository
from backend.app.services.annotation_service import AnnotationService
from backend.app.services.report_service import ReportService

logger = logging.getLogger(__name__)

PRECOMPUTED_RUN_PATH = DATA_DIR / "precomputed" / "chr21_run.json"
GNOMAD_SEED_PATH = DATA_DIR / "precomputed" / "gnomad_chr21_cache.json"


class PrecomputedService:
    @classmethod
    def ensure_gnomad_seed_loaded(cls) -> int:
        """Idempotently seeds gnomad_cache from verified chr21 lookups if empty."""
        if not GNOMAD_SEED_PATH.exists():
            return 0
        conn = get_db_connection()
        try:
            count = conn.execute("SELECT COUNT(*) FROM gnomad_cache").fetchone()[0]
            if count > 0:
                return 0
            with open(GNOMAD_SEED_PATH, "r", encoding="utf-8") as f:
                rows = json.load(f)
            with conn:
                for r in rows:
                    conn.execute(
                        """
                        INSERT OR IGNORE INTO gnomad_cache (
                            variant_id, chrom, pos, ref, alt, dataset, found, status,
                            rsid, af_sas, af_global, ac_sas, an_sas, ac_global, an_global,
                            source_subset, raw_json, fetched_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        (
                            r["variant_id"], r["chrom"], int(r["pos"]), r["ref"], r["alt"],
                            r.get("dataset", "gnomad_r4"), int(r.get("found", 0)), r["status"],
                            r.get("rsid"), r.get("af_sas"), r.get("af_global"),
                            r.get("ac_sas"), r.get("an_sas"), r.get("ac_global"), r.get("an_global"),
                            r.get("source_subset"), None, r["fetched_at"],
                        ),
                    )
            return len(rows)
        finally:
            conn.close()

    @classmethod
    def ensure_precomputed_job_registered(cls) -> str | None:
        """
        Idempotently registers data/precomputed/chr21_run.json into SQLite as a
        completed job so Dashboard, Results, Reports, and History display real
        precomputed SEQC2 HCC1395 chr21 data immediately on startup.
        """
        cls.ensure_gnomad_seed_loaded()
        if not PRECOMPUTED_RUN_PATH.exists():
            logger.info("No precomputed chr21 run found at %s", PRECOMPUTED_RUN_PATH)
            return None

        with open(PRECOMPUTED_RUN_PATH, "r", encoding="utf-8") as f:
            payload = json.load(f)

        job_id = payload.get("job_id", "seqc2-hcc1395-chr21-test200")
        target_dataset_name = "SEQC2 HCC1395 chr21 evaluation (200 candidates)"
        existing = JobRepository.get_job(job_id)
        if existing and existing.get("status") == "completed":
            # Ensure renamed dataset display name stays synced in SQLite
            cur_name = (existing.get("config") or {}).get("dataset_name")
            if cur_name != target_dataset_name:
                cfg = dict(existing.get("config") or {})
                cfg["dataset_name"] = target_dataset_name
                summ = dict(existing.get("summary") or {})
                summ["dataset_name"] = target_dataset_name
                conn = get_db_connection()
                conn.execute(
                    "UPDATE analysis_jobs SET config_json = ?, summary_json = ? WHERE id = ?",
                    (json.dumps(cfg), json.dumps(summ), job_id),
                )
                conn.commit()
                conn.close()
                ReportService.save_and_register_report(job_id)
            else:
                report_file = OUTPUTS_DIR / job_id / "report.html"
                if not report_file.exists():
                    ReportService.save_and_register_report(job_id)
            return job_id

        # If partially present (e.g. interrupted), replace cleanly
        if existing:
            conn = get_db_connection()
            conn.execute("DELETE FROM analysis_jobs WHERE id = ?", (job_id,))
            conn.commit()
            conn.close()

        created_at = payload.get("created_at") or datetime.now(timezone.utc).isoformat()
        completed_at = payload.get("completed_at") or created_at
        threshold = float(payload.get("decision_threshold", 0.4484788179397583))

        config = {
            "dataset_name": target_dataset_name,
            "split": payload.get("split", "test"),
            "genome_build": payload.get("genome_build", "GRCh38"),
            "region": payload.get("region", "chr21"),
            "checkpoint_name": payload.get("checkpoint_name", "best.pt"),
            "checkpoint_path": payload.get("checkpoint_path", "data/checkpoints/best.pt"),
            "checkpoint_sha256": payload.get("checkpoint_sha256", ""),
            "decision_threshold": threshold,
            "model_architecture": payload.get("model_architecture", "dual_stream_cnn_transformer"),
            "precomputed": True,
            "source_counts": payload.get("source_counts", {}),
        }

        candidates = payload.get("candidates", [])
        metrics = payload.get("metrics", {})

        summary = {
            "dataset_name": config["dataset_name"],
            "checkpoint_name": config["checkpoint_name"],
            "total_candidates": len(candidates),
            "retained_calls": sum(1 for c in candidates if c.get("call")),
            "low_vaf_candidates": sum(1 for c in candidates if c.get("vaf", 1.0) < 0.05),
            "model_architecture": config["model_architecture"],
            "calibrated_threshold": threshold,
            "truth_metrics": metrics,
            "completed_at": completed_at,
        }

        conn = get_db_connection()
        cursor = conn.cursor()
        cursor.execute("""
            INSERT INTO analysis_jobs (
                id, status, stage, progress_percent, current_step, total_steps,
                created_at, started_at, completed_at, error_message, config_json, summary_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """, (
            job_id, "completed", "Completed", 100.0, 8, 8,
            created_at, created_at, completed_at, None,
            json.dumps(config), json.dumps(summary)
        ))

        stage_messages = [
            ("Validating inputs", "SEQC2 HCC1395 chr21 BAM, GRCh38.d1.vd1 FASTA, truth VCF, and High-Confidence BED v1.2"),
            ("Generating candidates", f"core/candidate_generation.py scanned chr21 HC regions; test split sampled ({len(candidates)} candidates)"),
            ("Extracting features", "core/real_data.py built (5, 64, 21) pileup and (301,) sequence context tensors"),
            ("Loading model", f"Loaded {config['checkpoint_name']} (ExplainSomaticModel, threshold={threshold:.4f})"),
            ("Running inference", "core/variant_caller.py evaluated all 200 candidates"),
            ("Generating explanations", "core/explain.py extracted 64x21 Grad-CAM heatmaps and 301-bp attention profiles"),
            ("Annotating variants", "Prepared offline annotation status (ClinVar live query optional, COSMIC/OncoKB/gnomAD not configured)"),
            ("Generating report", "Rendered HTML research report"),
        ]
        for st_name, st_msg in stage_messages:
            cursor.execute("""
                INSERT INTO job_stage_history (job_id, stage, timestamp, message)
                VALUES (?, ?, ?, ?)
            """, (job_id, st_name, completed_at, st_msg))

        input_sources = payload.get("input_sources", [
            {"file_type": "bam", "original_filename": "WGS_IL_T_1.bwa.dedup.bam (chr21 slice)", "stored_path": "NCBI FTP SEQC2", "file_size": 0, "sha256": None},
            {"file_type": "fasta", "original_filename": "GRCh38.d1.vd1.fa", "stored_path": "GDC Reference GRCh38.d1.vd1", "file_size": 0, "sha256": None},
            {"file_type": "vcf", "original_filename": "high-confidence_sSNV_in_HC_regions_v1.2.1.vcf.gz", "stored_path": "data/seqc2_truth.vcf.gz", "file_size": 0, "sha256": None},
            {"file_type": "bed", "original_filename": "High-Confidence_Regions_v1.2.bed", "stored_path": "SEQC2 Release v1.2", "file_size": 0, "sha256": None},
        ])
        for src in input_sources:
            cursor.execute("""
                INSERT INTO input_files (job_id, file_type, original_filename, stored_path, file_size, sha256)
                VALUES (?, ?, ?, ?, ?, ?)
            """, (
                job_id, src.get("file_type", "unknown"), src.get("original_filename", ""),
                src.get("stored_path", ""), int(src.get("file_size", 0)), src.get("sha256")
            ))

        conn.commit()
        conn.close()

        variant_records = []
        for c in candidates:
            vaf = float(c["vaf"])
            is_low_vaf = vaf < 0.05
            ann = c.get("annotation") or AnnotationService.annotate_variant(
                chrom=c["chrom"],
                pos_1based=int(c["pos_1based"]),
                ref=c["ref"],
                alt=c["alt"],
                genome_build=config["genome_build"],
                offline=True,
            )
            any_flagged = bool(ann.get("any_clinically_flagged", False))
            variant_records.append({
                "variant_key": c["variant_key"],
                "chrom": c["chrom"],
                "pos_1based": int(c["pos_1based"]),
                "ref": c["ref"],
                "alt": c["alt"],
                "depth": int(c["depth"]),
                "alt_count": int(c["alt_count"]),
                "vaf": vaf,
                "is_low_vaf": is_low_vaf,
                "probability": float(c["probability"]),
                "is_variant_call": bool(c["call"]),
                "decision_threshold": float(c.get("decision_threshold", threshold)),
                "is_multiallelic": bool(c.get("is_multiallelic", False)),
                "truth_label": int(c["truth_label"]),
                "annotation_status": "flagged" if any_flagged else "completed",
            })

            explanation_dict = {
                "pileup_heatmap": c["gradcam"],
                "top_reads": c.get("top_reads", []),
                "context_attention": c["attention_profile"],
                "top_context_offsets": c.get("top_context_offsets", []),
            }
            JobRepository.save_explanation(
                job_id=job_id,
                variant_key=c["variant_key"],
                explanation_dict=explanation_dict,
            )
            JobRepository.save_annotation(
                job_id=job_id,
                variant_key=c["variant_key"],
                sources=ann.get("sources", []),
                any_clinically_flagged=any_flagged,
            )

        JobRepository.save_variants(job_id, variant_records)
        ReportService.save_and_register_report(job_id)
        logger.info("Registered precomputed SEQC2 chr21 job %s (%d candidates)", job_id, len(variant_records))
        return job_id

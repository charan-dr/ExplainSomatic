import json
import sqlite3
from datetime import datetime, timezone
from backend.app.models.database import get_db_connection

class JobRepository:
    @staticmethod
    def create_job(job_id: str, config: dict):
        now = datetime.now(timezone.utc).isoformat()
        conn = get_db_connection()
        cursor = conn.cursor()
        cursor.execute("""
            INSERT INTO analysis_jobs (
                id, status, stage, progress_percent, current_step, total_steps,
                created_at, config_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """, (
            job_id, "queued", "Queued", 0.0, 0, 0,
            now, json.dumps(config)
        ))
        cursor.execute("""
            INSERT INTO job_stage_history (job_id, stage, timestamp, message)
            VALUES (?, ?, ?, ?)
        """, (job_id, "Queued", now, "Job created and queued for execution"))
        conn.commit()
        conn.close()

    @staticmethod
    def update_job_stage(job_id: str, stage: str, message: str = None,
                         current_step: int = None, total_steps: int = None,
                         progress_percent: float = None):
        now = datetime.now(timezone.utc).isoformat()
        conn = get_db_connection()
        cursor = conn.cursor()
        
        # Calculate progress percent if step info given
        if current_step is not None and total_steps is not None and total_steps > 0:
            calc_percent = round((current_step / total_steps) * 100.0, 1)
        elif progress_percent is not None:
            calc_percent = progress_percent
        else:
            calc_percent = None

        set_clause = ["stage = ?", "status = ?"]
        params = [stage, "running"]
        
        if calc_percent is not None:
            set_clause.append("progress_percent = ?")
            params.append(calc_percent)
        if current_step is not None:
            set_clause.append("current_step = ?")
            params.append(current_step)
        if total_steps is not None:
            set_clause.append("total_steps = ?")
            params.append(total_steps)
            
        params.append(job_id)
        
        cursor.execute(f"UPDATE analysis_jobs SET {', '.join(set_clause)} WHERE id = ?", tuple(params))
        cursor.execute("""
            INSERT INTO job_stage_history (job_id, stage, timestamp, message)
            VALUES (?, ?, ?, ?)
        """, (job_id, stage, now, message or f"Transitioned to stage: {stage}"))
        conn.commit()
        conn.close()

    @staticmethod
    def complete_job(job_id: str, summary: dict):
        now = datetime.now(timezone.utc).isoformat()
        conn = get_db_connection()
        cursor = conn.cursor()
        cursor.execute("""
            UPDATE analysis_jobs
            SET status = 'completed', stage = 'Completed', progress_percent = 100.0,
                completed_at = ?, summary_json = ?
            WHERE id = ?
        """, (now, json.dumps(summary), job_id))
        cursor.execute("""
            INSERT INTO job_stage_history (job_id, stage, timestamp, message)
            VALUES (?, ?, ?, ?)
        """, (job_id, "Completed", now, "Analysis completed successfully"))
        conn.commit()
        conn.close()

    @staticmethod
    def fail_job(job_id: str, error_message: str):
        now = datetime.now(timezone.utc).isoformat()
        conn = get_db_connection()
        cursor = conn.cursor()
        cursor.execute("""
            UPDATE analysis_jobs
            SET status = 'failed', stage = 'Failed', completed_at = ?, error_message = ?
            WHERE id = ?
        """, (now, error_message, job_id))
        cursor.execute("""
            INSERT INTO job_stage_history (job_id, stage, timestamp, message)
            VALUES (?, ?, ?, ?)
        """, (job_id, "Failed", now, f"Analysis failed: {error_message}"))
        conn.commit()
        conn.close()

    @staticmethod
    def get_job(job_id: str):
        conn = get_db_connection()
        cursor = conn.cursor()
        cursor.execute("SELECT * FROM analysis_jobs WHERE id = ?", (job_id,))
        row = cursor.fetchone()
        conn.close()
        if not row:
            return None
        d = dict(row)
        d["config"] = json.loads(d["config_json"]) if d.get("config_json") else {}
        d["summary"] = json.loads(d["summary_json"]) if d.get("summary_json") else None
        return d

    @staticmethod
    def list_jobs(limit: int = 50, offset: int = 0):
        conn = get_db_connection()
        cursor = conn.cursor()
        cursor.execute("""
            SELECT id, status, stage, progress_percent, current_step, total_steps,
                   created_at, started_at, completed_at, error_message, summary_json
            FROM analysis_jobs
            ORDER BY created_at DESC
            LIMIT ? OFFSET ?
        """, (limit, offset))
        rows = cursor.fetchall()
        conn.close()
        jobs = []
        for r in rows:
            d = dict(r)
            d["summary"] = json.loads(d["summary_json"]) if d.get("summary_json") else None
            jobs.append(d)
        return jobs

    @staticmethod
    def get_job_stages(job_id: str):
        conn = get_db_connection()
        cursor = conn.cursor()
        cursor.execute("""
            SELECT stage, timestamp, message, duration_seconds
            FROM job_stage_history
            WHERE job_id = ?
            ORDER BY id ASC
        """, (job_id,))
        rows = cursor.fetchall()
        conn.close()
        return [dict(r) for r in rows]

    @staticmethod
    def add_input_file(job_id: str, file_type: str, original_filename: str, stored_path: str, file_size: int, sha256: str = None):
        conn = get_db_connection()
        cursor = conn.cursor()
        cursor.execute("""
            INSERT INTO input_files (job_id, file_type, original_filename, stored_path, file_size, sha256)
            VALUES (?, ?, ?, ?, ?, ?)
        """, (job_id, file_type, original_filename, stored_path, file_size, sha256))
        conn.commit()
        conn.close()

    @staticmethod
    def get_input_files(job_id: str):
        conn = get_db_connection()
        cursor = conn.cursor()
        cursor.execute("""
            SELECT file_type, original_filename, stored_path, file_size, sha256
            FROM input_files
            WHERE job_id = ?
        """, (job_id,))
        rows = cursor.fetchall()
        conn.close()
        return [dict(r) for r in rows]

    @staticmethod
    def save_variants(job_id: str, variant_records: list):
        conn = get_db_connection()
        cursor = conn.cursor()
        cursor.executemany("""
            INSERT INTO variant_results (
                job_id, variant_key, chrom, pos_1based, ref, alt,
                depth, alt_count, vaf, is_low_vaf, probability,
                is_variant_call, decision_threshold, is_multiallelic, annotation_status
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """, [
            (
                job_id, v["variant_key"], v["chrom"], v["pos_1based"], v["ref"], v["alt"],
                v["depth"], v["alt_count"], v["vaf"], 1 if v["is_low_vaf"] else 0,
                v["probability"], 1 if v["is_variant_call"] else 0, v["decision_threshold"],
                1 if v.get("is_multiallelic") else 0, v.get("annotation_status", "pending")
            ) for v in variant_records
        ])
        conn.commit()
        conn.close()

    @staticmethod
    def get_variants(job_id: str, chrom: str = None, min_vaf: float = None, max_vaf: float = None,
                     is_variant_call: bool = None, is_low_vaf: bool = None, limit: int = 100, offset: int = 0):
        conn = get_db_connection()
        cursor = conn.cursor()
        query = "SELECT * FROM variant_results WHERE job_id = ?"
        params = [job_id]
        
        if chrom:
            query += " AND chrom = ?"
            params.append(chrom)
        if min_vaf is not None:
            query += " AND vaf >= ?"
            params.append(min_vaf)
        if max_vaf is not None:
            query += " AND vaf <= ?"
            params.append(max_vaf)
        if is_variant_call is not None:
            query += " AND is_variant_call = ?"
            params.append(1 if is_variant_call else 0)
        if is_low_vaf is not None:
            query += " AND is_low_vaf = ?"
            params.append(1 if is_low_vaf else 0)
            
        query += " ORDER BY pos_1based ASC LIMIT ? OFFSET ?"
        params.extend([limit, offset])
        
        cursor.execute(query, tuple(params))
        rows = cursor.fetchall()
        
        # Get count
        count_query = "SELECT COUNT(*) FROM variant_results WHERE job_id = ?"
        cursor.execute(count_query, (job_id,))
        total = cursor.fetchone()[0]
        
        conn.close()
        
        variants = []
        for r in rows:
            d = dict(r)
            d["is_low_vaf"] = bool(d["is_low_vaf"])
            d["is_variant_call"] = bool(d["is_variant_call"])
            d["is_multiallelic"] = bool(d["is_multiallelic"])
            variants.append(d)
        return {"items": variants, "total": total}

    @staticmethod
    def get_variant_detail(job_id: str, variant_key: str):
        conn = get_db_connection()
        cursor = conn.cursor()
        cursor.execute("SELECT * FROM variant_results WHERE job_id = ? AND variant_key = ?", (job_id, variant_key))
        v_row = cursor.fetchone()
        if not v_row:
            conn.close()
            return None
        variant = dict(v_row)
        variant["is_low_vaf"] = bool(variant["is_low_vaf"])
        variant["is_variant_call"] = bool(variant["is_variant_call"])
        variant["is_multiallelic"] = bool(variant["is_multiallelic"])
        
        cursor.execute("SELECT * FROM variant_explanations WHERE job_id = ? AND variant_key = ?", (job_id, variant_key))
        exp_row = cursor.fetchone()
        if exp_row:
            variant["explanation"] = {
                "top_reads": json.loads(exp_row["top_reads_json"]) if exp_row["top_reads_json"] else [],
                "top_context_offsets": json.loads(exp_row["top_context_offsets_json"]) if exp_row["top_context_offsets_json"] else [],
                "heatmap_artifact_path": exp_row["heatmap_artifact_path"],
                "attention_artifact_path": exp_row["attention_artifact_path"],
                "data": json.loads(exp_row["explanation_json"]) if exp_row["explanation_json"] else None
            }
        else:
            variant["explanation"] = None
            
        cursor.execute("SELECT * FROM variant_annotations WHERE job_id = ? AND variant_key = ?", (job_id, variant_key))
        ann_row = cursor.fetchone()
        if ann_row:
            variant["annotation"] = {
                "sources": json.loads(ann_row["sources_json"]),
                "any_clinically_flagged": bool(ann_row["any_clinically_flagged"])
            }
        else:
            variant["annotation"] = None
            
        conn.close()
        return variant

    @staticmethod
    def save_explanation(job_id: str, variant_key: str, explanation_dict: dict,
                         heatmap_path: str = None, attention_path: str = None):
        conn = get_db_connection()
        cursor = conn.cursor()
        cursor.execute("""
            INSERT INTO variant_explanations (
                job_id, variant_key, top_reads_json, top_context_offsets_json,
                heatmap_artifact_path, attention_artifact_path, explanation_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?)
        """, (
            job_id, variant_key,
            json.dumps(explanation_dict.get("top_reads", [])),
            json.dumps(explanation_dict.get("top_context_offsets", [])),
            heatmap_path, attention_path,
            json.dumps(explanation_dict)
        ))
        conn.commit()
        conn.close()

    @staticmethod
    def get_explanation(job_id: str, variant_key: str):
        conn = get_db_connection()
        cursor = conn.cursor()
        cursor.execute("SELECT * FROM variant_explanations WHERE job_id = ? AND variant_key = ?", (job_id, variant_key))
        row = cursor.fetchone()
        conn.close()
        if not row:
            return None
        d = dict(row)
        return {
            "top_reads": json.loads(d["top_reads_json"]) if d.get("top_reads_json") else [],
            "top_context_offsets": json.loads(d["top_context_offsets_json"]) if d.get("top_context_offsets_json") else [],
            "heatmap_artifact_path": d.get("heatmap_artifact_path"),
            "attention_artifact_path": d.get("attention_artifact_path"),
            "data": json.loads(d["explanation_json"]) if d.get("explanation_json") else None
        }

    @staticmethod
    def save_annotation(job_id: str, variant_key: str, sources: list, any_clinically_flagged: bool):
        conn = get_db_connection()
        cursor = conn.cursor()
        cursor.execute("""
            INSERT INTO variant_annotations (
                job_id, variant_key, sources_json, any_clinically_flagged
            ) VALUES (?, ?, ?, ?)
        """, (
            job_id, variant_key, json.dumps(sources), 1 if any_clinically_flagged else 0
        ))
        cursor.execute("""
            UPDATE variant_results
            SET annotation_status = ?
            WHERE job_id = ? AND variant_key = ?
        """, ("flagged" if any_clinically_flagged else "completed", job_id, variant_key))
        conn.commit()
        conn.close()

    @staticmethod
    def add_artifact(job_id: str, artifact_type: str, file_path: str, file_size: int):
        now = datetime.now(timezone.utc).isoformat()
        conn = get_db_connection()
        cursor = conn.cursor()
        cursor.execute("""
            INSERT INTO job_artifacts (job_id, artifact_type, file_path, file_size, created_at)
            VALUES (?, ?, ?, ?, ?)
        """, (job_id, artifact_type, file_path, file_size, now))
        conn.commit()
        conn.close()

    @staticmethod
    def get_artifacts(job_id: str):
        conn = get_db_connection()
        cursor = conn.cursor()
        cursor.execute("SELECT id, artifact_type, file_path, file_size, created_at FROM job_artifacts WHERE job_id = ?", (job_id,))
        rows = cursor.fetchall()
        conn.close()
        return [dict(r) for r in rows]

    @staticmethod
    def get_dashboard_metrics():
        conn = get_db_connection()
        cursor = conn.cursor()
        cursor.execute("SELECT COUNT(*) FROM analysis_jobs")
        total_jobs = cursor.fetchone()[0]
        
        cursor.execute("SELECT COUNT(*) FROM analysis_jobs WHERE status = 'completed'")
        completed_jobs = cursor.fetchone()[0]
        
        cursor.execute("SELECT COUNT(*) FROM analysis_jobs WHERE status = 'failed'")
        failed_jobs = cursor.fetchone()[0]
        
        cursor.execute("SELECT COUNT(*) FROM variant_results")
        total_candidates = cursor.fetchone()[0]
        
        cursor.execute("SELECT COUNT(*) FROM variant_results WHERE is_variant_call = 1")
        retained_calls = cursor.fetchone()[0]
        
        cursor.execute("SELECT COUNT(*) FROM variant_results WHERE is_low_vaf = 1")
        low_vaf_candidates = cursor.fetchone()[0]
        
        # VAF distribution buckets
        cursor.execute("""
            SELECT 
                SUM(CASE WHEN vaf < 0.05 THEN 1 ELSE 0 END) as vaf_0_to_5,
                SUM(CASE WHEN vaf >= 0.05 AND vaf < 0.10 THEN 1 ELSE 0 END) as vaf_5_to_10,
                SUM(CASE WHEN vaf >= 0.10 AND vaf < 0.20 THEN 1 ELSE 0 END) as vaf_10_to_20,
                SUM(CASE WHEN vaf >= 0.20 AND vaf < 0.50 THEN 1 ELSE 0 END) as vaf_20_to_50,
                SUM(CASE WHEN vaf >= 0.50 THEN 1 ELSE 0 END) as vaf_50_plus
            FROM variant_results
        """)
        vaf_row = cursor.fetchone()
        vaf_distribution = {
            "0-5%": vaf_row[0] or 0,
            "5-10%": vaf_row[1] or 0,
            "10-20%": vaf_row[2] or 0,
            "20-50%": vaf_row[3] or 0,
            "50%+": vaf_row[4] or 0,
        }
        
        conn.close()
        return {
            "total_jobs": total_jobs,
            "completed_jobs": completed_jobs,
            "failed_jobs": failed_jobs,
            "total_candidates": total_candidates,
            "retained_calls": retained_calls,
            "low_vaf_candidates": low_vaf_candidates,
            "vaf_distribution": vaf_distribution
        }

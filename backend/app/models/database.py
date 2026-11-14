import sqlite3
import json
import logging
from datetime import datetime, timezone
from backend.app.config import Config

logger = logging.getLogger(__name__)

def get_db_connection():
    conn = sqlite3.connect(Config.DATABASE_URI, timeout=30.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode = WAL")
    conn.execute("PRAGMA foreign_keys = ON")
    return conn

def init_db():
    conn = get_db_connection()
    cursor = conn.cursor()
    
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS analysis_jobs (
        id TEXT PRIMARY KEY,
        status TEXT NOT NULL,
        stage TEXT NOT NULL,
        progress_percent REAL DEFAULT 0.0,
        current_step INTEGER DEFAULT 0,
        total_steps INTEGER DEFAULT 0,
        created_at TEXT NOT NULL,
        started_at TEXT,
        completed_at TEXT,
        error_message TEXT,
        config_json TEXT NOT NULL,
        summary_json TEXT
    )
    """)
    
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS job_stage_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        job_id TEXT NOT NULL,
        stage TEXT NOT NULL,
        timestamp TEXT NOT NULL,
        message TEXT,
        duration_seconds REAL,
        FOREIGN KEY (job_id) REFERENCES analysis_jobs(id) ON DELETE CASCADE
    )
    """)
    
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS input_files (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        job_id TEXT NOT NULL,
        file_type TEXT NOT NULL,
        original_filename TEXT NOT NULL,
        stored_path TEXT NOT NULL,
        file_size INTEGER NOT NULL,
        sha256 TEXT,
        FOREIGN KEY (job_id) REFERENCES analysis_jobs(id) ON DELETE CASCADE
    )
    """)
    
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS variant_results (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        job_id TEXT NOT NULL,
        variant_key TEXT NOT NULL,
        chrom TEXT NOT NULL,
        pos_1based INTEGER NOT NULL,
        ref TEXT NOT NULL,
        alt TEXT NOT NULL,
        depth INTEGER NOT NULL,
        alt_count INTEGER NOT NULL,
        vaf REAL NOT NULL,
        is_low_vaf INTEGER NOT NULL,
        probability REAL NOT NULL,
        is_variant_call INTEGER NOT NULL,
        decision_threshold REAL NOT NULL,
        is_multiallelic INTEGER NOT NULL,
        annotation_status TEXT,
        FOREIGN KEY (job_id) REFERENCES analysis_jobs(id) ON DELETE CASCADE
    )
    """)
    
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS variant_explanations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        job_id TEXT NOT NULL,
        variant_key TEXT NOT NULL,
        top_reads_json TEXT,
        top_context_offsets_json TEXT,
        heatmap_artifact_path TEXT,
        attention_artifact_path TEXT,
        explanation_json TEXT,
        FOREIGN KEY (job_id) REFERENCES analysis_jobs(id) ON DELETE CASCADE
    )
    """)
    
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS variant_annotations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        job_id TEXT NOT NULL,
        variant_key TEXT NOT NULL,
        sources_json TEXT NOT NULL,
        any_clinically_flagged INTEGER NOT NULL,
        FOREIGN KEY (job_id) REFERENCES analysis_jobs(id) ON DELETE CASCADE
    )
    """)
    
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS job_artifacts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        job_id TEXT NOT NULL,
        artifact_type TEXT NOT NULL,
        file_path TEXT NOT NULL,
        file_size INTEGER NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (job_id) REFERENCES analysis_jobs(id) ON DELETE CASCADE
    )
    """)
    
    # Indexes for fast lookup
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_variant_job ON variant_results(job_id)")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_variant_key ON variant_results(job_id, variant_key)")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_stage_job ON job_stage_history(job_id)")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_artifacts_job ON job_artifacts(job_id)")
    
    conn.commit()
    conn.close()
    logger.info("Database schema initialized successfully at %s", Config.DATABASE_URI)

if __name__ == "__main__":
    init_db()

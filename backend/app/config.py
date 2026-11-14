import os
from pathlib import Path

# Base Paths
BASE_DIR = Path(__file__).resolve().parent.parent.parent
DATA_DIR = BASE_DIR / "data"
CORE_DIR = BASE_DIR / "core"

UPLOADS_DIR = DATA_DIR / "uploads"
REFERENCES_DIR = DATA_DIR / "references"
CHECKPOINTS_DIR = DATA_DIR / "checkpoints"
OUTPUTS_DIR = DATA_DIR / "outputs"
DATABASE_PATH = DATA_DIR / "explainsomatic.db"

# Ensure runtime directories exist
for path in [UPLOADS_DIR, REFERENCES_DIR, CHECKPOINTS_DIR, OUTPUTS_DIR]:
    path.mkdir(parents=True, exist_ok=True)

class Config:
    SECRET_KEY = os.environ.get("EXPLAINSOMATIC_SECRET_KEY", "explainsomatic-dev-secret-key-2026")
    DATABASE_URI = str(DATABASE_PATH)
    MAX_CONTENT_LENGTH = int(os.environ.get("MAX_CONTENT_LENGTH", 1024 * 1024 * 1024))  # 1 GB max upload
    ALLOWED_ORIGINS = os.environ.get("ALLOWED_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000,http://127.0.0.1:3000").split(",")
    DEFAULT_CHECKPOINT_PATH = str(CHECKPOINTS_DIR / "best.pt")
    
    # Assembly settings
    DEFAULT_GENOME_BUILD = os.environ.get("DEFAULT_GENOME_BUILD", "GRCh38")
    CLINVAR_TIMEOUT_SEC = int(os.environ.get("CLINVAR_TIMEOUT_SEC", 8))
    
    # Compute settings
    FORCE_CPU = os.environ.get("FORCE_CPU", "0") == "1"
    
    # Retention / Cleanup policy (in days, 0 = keep forever)
    JOB_RETENTION_DAYS = int(os.environ.get("JOB_RETENTION_DAYS", 30))

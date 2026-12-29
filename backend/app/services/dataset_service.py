"""
dataset_service.py
------------------
Tracks integrated datasets present on disk or actively connected endpoints.
"""

from backend.app.config import DATA_DIR
from backend.app.services.annotation_service import AnnotationService
from backend.app.services.gnomad_service import GnomadFilterService


class DatasetService:
    @classmethod
    def get_datasets_matrix(cls) -> dict:
        seqc2_vcf_path = DATA_DIR / "seqc2_truth.vcf.gz"
        precomputed_path = DATA_DIR / "precomputed" / "chr21_run.json"

        seqc2_downloaded = seqc2_vcf_path.exists()
        seqc2_size = seqc2_vcf_path.stat().st_size if seqc2_downloaded else 0
        precomputed_exists = precomputed_path.exists()
        precomputed_size = precomputed_path.stat().st_size if precomputed_exists else 0

        gnomad_stats = GnomadFilterService.get_cache_stats()
        clinvar_health = AnnotationService.check_clinvar_health()

        return {
            "title": "ExplainSomatic Integrated Datasets",
            "datasets": [
                {
                    "id": "seqc2_hcc1395",
                    "name": "SEQC2 HCC1395 (chr21)",
                    "role": "Primary chr21 somatic SNV benchmark (200 candidates)",
                    "source": "NCBI SRA: SRP162370 / FDA SEQC2",
                    "status": "ready" if (seqc2_downloaded or precomputed_exists) else "unavailable",
                    "detail": f"{round(precomputed_size / (1024 * 1024), 2)} MB precomputed tensor run",
                    "local_files": {
                        "truth_vcf": {
                            "path": str(seqc2_vcf_path),
                            "exists": seqc2_downloaded,
                            "size_bytes": seqc2_size,
                        },
                        "precomputed_chr21_run": {
                            "path": str(precomputed_path),
                            "exists": precomputed_exists,
                            "size_bytes": precomputed_size,
                        },
                    },
                },
                {
                    "id": "gnomad_v4_sas",
                    "name": "gnomAD v4 (GRCh38)",
                    "role": "South Asian & global germline population filter",
                    "source": "Broad Institute GraphQL API + SQLite cache",
                    "status": "integrated",
                    "detail": f"{gnomad_stats['total_cached']} cached variants ({gnomad_stats['found_count']} found)",
                },
                {
                    "id": "clinvar_grch38",
                    "name": "NCBI ClinVar (GRCh38)",
                    "role": "Clinical variant pathogenicity lookup",
                    "source": "NCBI Entrez E-utilities API",
                    "status": clinvar_health["status"],
                    "detail": clinvar_health["status_text"],
                },
            ],
        }

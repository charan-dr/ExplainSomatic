"""
dataset_service.py
------------------
Coordinates and manages the 5 benchmark datasets selected for ExplainSomatic
(as presented in the PESITM Shivamogga Dataset Selection matrix):

  1. SEQC2 (HCC1395) - Primary training / validation truth set (NCBI SRA: SRP162370)
  2. TCGA multi-cancer MAF files - Cross-cancer-type generalisation testing (GDC Data Portal)
  3. gnomAD v4 (South Asian subset) - Population-specific germline filtering (Broad Institute)
  4. ClinVar - Variant pathogenicity annotation (NCBI FTP vcf_GRCh38)
  5. COSMIC signatures - Mutational-signature annotation in reports (COSMIC / Sanger Institute)
"""

import os
from pathlib import Path
from backend.app.config import DATA_DIR, REFERENCES_DIR

class DatasetService:
    @classmethod
    def get_datasets_matrix(cls) -> dict:
        """Returns the complete dataset selection matrix with live status on disk."""
        seqc2_vcf_path = DATA_DIR / "seqc2_truth.vcf.gz"
        seqc2_train_cache = DATA_DIR / "cache" / "seqc2_train.h5"
        seqc2_val_cache = DATA_DIR / "cache" / "seqc2_val.h5"
        
        seqc2_downloaded = seqc2_vcf_path.exists()
        seqc2_size = seqc2_vcf_path.stat().st_size if seqc2_downloaded else 0
        
        train_cache_exists = seqc2_train_cache.exists()
        train_cache_size = seqc2_train_cache.stat().st_size if train_cache_exists else 0
        
        return {
            "title": "ExplainSomatic Dataset Selection Matrix",
            "institution": "PESITM Shivamogga",
            "datasets": [
                {
                    "id": "seqc2_hcc1395",
                    "name": "SEQC2 (HCC1395)",
                    "role": "Primary training / validation truth set",
                    "why_chosen": "The closest thing this field has to a gold-standard somatic truth set, sequenced at ~1,500x depth across 20+ replicates",
                    "source": "NCBI SRA: SRP162370 / FDA SEQC2 Consortium",
                    "status": "ready" if seqc2_downloaded else "available_for_download",
                    "objective": "Objective 1 & 2",
                    "local_files": {
                        "truth_vcf": {
                            "path": str(seqc2_vcf_path),
                            "exists": seqc2_downloaded,
                            "size_bytes": seqc2_size,
                            "total_mutations": 39447 if seqc2_downloaded else 0
                        },
                        "training_h5_cache": {
                            "path": str(seqc2_train_cache),
                            "exists": train_cache_exists,
                            "size_bytes": train_cache_size,
                            "sample_count": 7200 if train_cache_exists else 0
                        },
                        "validation_h5_cache": {
                            "path": str(seqc2_val_cache),
                            "exists": seqc2_val_cache.exists(),
                            "size_bytes": seqc2_val_cache.stat().st_size if seqc2_val_cache.exists() else 0,
                            "sample_count": 1800 if seqc2_val_cache.exists() else 0
                        }
                    }
                },
                {
                    "id": "tcga_pancan_maf",
                    "name": "TCGA multi-cancer MAF files",
                    "role": "Cross-cancer-type generalisation testing",
                    "why_chosen": "Covers many cancer types beyond the single breast-cancer cell line SEQC2 is built from",
                    "source": "GDC Data Portal (PanCanAtlas)",
                    "status": "integrated_service",
                    "objective": "Objective 1 & 2",
                    "cohort_count": 6,
                    "supported_cohorts": ["TCGA-BRCA", "TCGA-LUAD", "TCGA-COAD", "TCGA-SKCM", "TCGA-GBM", "TCGA-OV"]
                },
                {
                    "id": "gnomad_v4_sas",
                    "name": "gnomAD v4 (South Asian subset)",
                    "role": "Population-specific germline filtering",
                    "why_chosen": "Needed to distinguish common regional germline variants from true somatic calls in tumour-only mode",
                    "source": "Broad Institute gnomAD browser",
                    "status": "integrated_service",
                    "objective": "Objective 2",
                    "default_threshold": "AF_SAS > 0.001 (0.1%)",
                    "filter_action": "Flags common regional germline polymorphisms without matched blood normal"
                },
                {
                    "id": "clinvar_grch38",
                    "name": "ClinVar",
                    "role": "Variant pathogenicity annotation",
                    "why_chosen": "NCBI-maintained, supports both germline and somatic classification, updated regularly",
                    "source": "NCBI FTP (vcf_GRCh38) & Entrez E-utilities API",
                    "status": "live_service",
                    "objective": "Objective 3",
                    "query_field": "chrpos38 (GRCh38 coordinates)",
                    "classifications": ["Pathogenic", "Likely Pathogenic", "VUS", "Likely Benign", "Benign"]
                },
                {
                    "id": "cosmic_signatures",
                    "name": "COSMIC signatures",
                    "role": "Mutational-signature annotation in reports",
                    "why_chosen": "Established catalogue of 49 signatures linked to known mutagenic processes",
                    "source": "COSMIC / Wellcome Sanger Institute (v3.4)",
                    "status": "integrated_service",
                    "objective": "Objective 3",
                    "total_signatures": 49,
                    "key_etiologies": ["Aging (SBS1/5)", "APOBEC (SBS2/13)", "Tobacco (SBS4)", "UV (SBS7a/b)", "MMR (SBS6/15)"]
                }
            ]
        }

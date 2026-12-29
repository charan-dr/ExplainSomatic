# ExplainSomatic Implementation Status & Verification Matrix

**Platform Version:** 1.0.0  
**Scope:** SEQC2 HCC1395 Chromosome 21 Research Prototype

---

## 1. Feature Implementation Matrix

| Module / Capability | Target Objective | Primary Files | Status | Notes & Verified Evidence |
|---|---|---|---|---|
| **Dual-stream CNN-Transformer** | Objective 1 | `core/models.py`, `backend/app/services/checkpoint_service.py` | **Implemented & Verified** | 100/100 state dict keys match `ExplainSomaticModel(transformer_layers=6)` loaded from `data/checkpoints/best.pt` (`weights_only=True`, SHA-256 verified). |
| **Precomputed SEQC2 Chr21 Run** | Objectives 1 & 3 | `scripts/precompute_chr21.py`, `data/precomputed/chr21_run.json`, `backend/app/services/precomputed_service.py` | **Implemented & Verified** | Real execution in WSL with native `pysam` over chr21 HC BAM, GRCh38 FASTA, High-Confidence BED, and truth VCF. 200 test-split candidates (all 65 TPs + 135 random negatives) stored with `64x21` Grad-CAM and `301`-bp attention profiles. |
| **Truth-Label Metrics** | Foundation | `backend/app/models/database.py`, `backend/app/repositories/job_repository.py` | **Implemented & Verified** | Computes TP/FP/TN/FN, precision, recall, F1, and low-VAF (`<5%`) counts directly from stored `truth_label` rows without adjustment. |
| **Objective 3 Reporting & Explainability** | Objective 3 | `core/variant_caller.py`, `core/allele_resolver.py`, `core/explain.py`, `backend/app/services/report_service.py` | **Implemented & Verified** | Renders HTML research reports showing dataset (`SEQC2 HCC1395, chr21`), checkpoint (`best.pt`), truth metrics, and RUO notice. |
| **ClinVar Annotation** | Objective 3 | `backend/app/services/annotation_service.py` | **Optional Online Query** | Queries NCBI E-utilities when online; skips or reports unavailable cleanly in offline mode without fabricated entries. |
| **COSMIC & OncoKB** | Objective 3 | `backend/app/services/annotation_service.py` | **Not Configured** | Documented stubs requiring external API tokens. |
| **Population Filter (gnomAD)** | Objective 2 | `backend/app/services/gnomad_service.py`, `frontend/src/pages/Objective2Workspace.tsx`, `frontend/src/pages/DatasetInfo.tsx` | **Not Yet Integrated** | Returns `status: not_integrated` and shows nothing invented. |
| **Tumour-Only Low-VAF Calling** | Objective 2 | `backend/app/services/objective2_adapter.py` | **Not Configured** | Returns `status: not_configured` with `is_ready: false`. |
| **Live BAM/FASTA Job Submission** | Backend | `backend/app/services/job_service.py` | **Requires Native `pysam`** | Live alignment scanning requires Linux/WSL/Docker with native `pysam` and indexed BAM + FASTA inputs; returns explicit 400 error if missing. |

---

## 2. Observed Chromosome 21 Pilot Benchmarks

No benchmark accuracy is claimed beyond the observed chromosome 21 pilot evaluations of `best.pt`:

1. **`best.pt` Stored Validation Calibration (chr21 validation split, `n = 28,696`):**
   - Calibrated threshold: `0.4485` (floor `recall >= 0.50`)
   - Recall: `0.5000` (`n_high_vaf = 96`, `n_low_vaf = 0`, `low_vaf_recall = NaN`)
   - Precision: `0.0196`, F1: `0.0378`
2. **Precomputed Real Test-Split Sample (`data/precomputed/chr21_run.json`, `n = 200` candidates: all `65` test TPs + `135` randomly sampled negatives):**
   - `TP = 33`, `FP = 10`, `TN = 125`, `FN = 32`
   - Recall: `0.5077` (`33 / 65`)
   - Precision on sampled 65:135 subset: `0.7674` (`33 / 43`)
   - F1 on sampled subset: `0.6111`
   - Low-VAF (`< 5%`): `50` observed candidate sites (`1` truth positive in test split; `0` called by `best.pt`)

---

## 3. Clinical Research Disclaimer

**FOR RESEARCH USE ONLY (RUO).** ExplainSomatic is not a validated clinical diagnostic test. All outputs require expert molecular pathology review.

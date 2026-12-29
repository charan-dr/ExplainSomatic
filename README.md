# ExplainSomatic Full-Stack AI Platform

> **Deep-Learning Somatic Mutation Calling with Explainable Research Reporting**  
> *React + Vite + TypeScript + Flask + PyTorch + Objective 3 + `best.pt` Checkpoint + Reserved Objective 2*

---

## 1. Overview

**ExplainSomatic** is a full-stack bioinformatics research platform for somatic single-nucleotide variant (SNV) calling and explainability. It pairs a DeepVariant-style 5-channel CNN pileup encoder (`5 x 64 x 21`) with a 6-layer Transformer sequence context encoder (`301 bp`) via cross-attention fusion (`core/models.py`), combined with Objective 3 allele resolution, Grad-CAM (`64 x 21`) + sequence cross-attention (`301`) explanations, and HTML reporting (`core/`).

The application ships with a **precomputed real analysis** (`data/precomputed/chr21_run.json`) generated on WSL with native `pysam` from the SEQC2 HCC1395 chromosome 21 test split (`200` candidates: all `65` test-split truth positives plus `135` randomly sampled negatives) evaluated using `data/checkpoints/best.pt` and its calibrated threshold (`0.4485`).

### Benchmark Scope & Observed Chr21 Pilot Numbers

This prototype checkpoint (`best.pt`) was trained and calibrated **only on chromosome 21** of SEQC2 (HCC1395). No whole-genome or pan-cancer benchmark accuracy is claimed beyond these observed chromosome 21 pilot numbers:

- **Checkpoint Validation Split (`best.pt`, full unbalanced chr21 validation set, `n = 28,696`):**
  - Calibrated decision threshold: `0.4485` (tuned for recall floor `>= 0.50`)
  - Recall: `0.5000` (`n_high_vaf = 96`, `n_low_vaf = 0`, `low_vaf_recall = NaN`)
  - Precision: `0.0196` (reflects extreme somatic vs. non-somatic class imbalance on chr21)
  - F1: `0.0378`
- **Precomputed Real Test-Split Sample (`data/precomputed/chr21_run.json`, `n = 200` candidates: `65` truth positives + `135` random negatives, seed `42`):**
  - True Positives (TP): `33`, False Positives (FP): `10`, True Negatives (TN): `125`, False Negatives (FN): `32`
  - Recall: `0.5077` (`33 / 65`)
  - Precision on this 65:135 sampled subset: `0.7674` (`33 / 43`; note that sampled subset precision does not reflect whole-chromosome prevalence)
  - F1 on sampled subset: `0.6111`
  - Observed Low-VAF (`< 5%`) sites: `50` (`1` truth positive in test split; `0 / 1` recalled at threshold `0.4485`)

### Integration Status Summary

- **Objective 1 (Dual-Stream CNN-Transformer):** Integrated (`core/models.py`, `data/checkpoints/best.pt`).
- **Objective 3 (Explainable Reporting):** Integrated (`core/variant_caller.py`, `core/allele_resolver.py`, `core/explain.py`, `core/report.py`).
- **Objective 2 & Population Frequency Filtering (gnomAD):** **Not yet integrated** (UI and API clearly display `not_yet_integrated` / `not_configured` without placeholder scores).
- **Live BAM/FASTA Execution:** Requires Linux/WSL/Docker with native `pysam` (`pip install pysam`). On Windows hosts without `pysam`, the app runs offline directly against the precomputed SEQC2 HCC1395 chr21 SQLite job.

---

## 2. Repository Structure

```
ExplainSomatic/
├── frontend/                     # React + Vite + TypeScript + Tailwind CSS
├── backend/                      # Flask REST API, SQLite repository, adapters & services
│   ├── app/
│   │   ├── api/routes.py         # REST endpoints
│   │   ├── models/database.py    # SQLite WAL schema (includes truth_label column)
│   │   ├── repositories/         # Job, variant, truth-metrics & artifact queries
│   │   └── services/             # Checkpoint, Job, Precomputed, Annotation, Report services
│   ├── tests/                    # Automated pytest suite
│   └── run.py                    # Flask entry point (serves API + built frontend)
├── core/                         # Research Python modules (models, real_data, candidate_generation, Objective 3)
├── scripts/
│   ├── precompute_chr21.py       # Reproducible precomputation script (native pysam)
│   └── run_wsl_precompute.sh     # WSL runner used to build data/precomputed/chr21_run.json
└── data/
    ├── checkpoints/best.pt       # Supplied trained checkpoint (threshold = 0.4485)
    ├── precomputed/chr21_run.json # Precomputed real SEQC2 chr21 run (200 candidates)
    ├── outputs/                  # Generated HTML reports
    ├── seqc2_truth.vcf.gz        # SEQC2 HCC1395 high-confidence somatic truth VCF
    └── explainsomatic.db         # SQLite database pre-populated with the chr21 run
```

---

## 3. Running Offline & Running Tests

### Start the Full Application (Offline-Ready)

```powershell
python backend/run.py
```

Open `http://127.0.0.1:5000` in your browser. On startup, `PrecomputedService` ensures the `SEQC2 HCC1395, chr21` job (`seqc2-hcc1395-chr21-test200`) is registered in `data/explainsomatic.db`, so **Dashboard**, **Variant Results**, **Explainability**, **Reports**, **Annotation**, and **Analysis History** display real precomputed outputs offline.

### Run Backend Tests & Frontend Build

```powershell
pytest backend/tests/ -v
npm --prefix frontend run build
```

---

## 4. Research Use Only Disclaimer

**FOR RESEARCH USE ONLY (RUO).** ExplainSomatic is a chromosome 21 research prototype intended solely for bioinformatics and academic evaluation. Outputs from `best.pt` and automated annotations are not an independently validated clinical diagnostic test and must not be used to guide patient care.

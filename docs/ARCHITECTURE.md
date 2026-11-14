# ExplainSomatic Architecture and System Specification

## 1. System Architecture Overview

ExplainSomatic is a full-stack genomic AI platform integrating deep-learning somatic mutation calling with explainable, clinically annotated reporting.

```
React + Vite Frontend (TypeScript + Tailwind CSS)
    │
    │ REST API (JSON / Multipart HTTP)
    ▼
Flask Backend (Python 3.13)
    │
    ├── Input File Validation & Secure Staging (`data/uploads`)
    │
    ├── Persistent Background Job Manager (`backend/app/services/job_service.py`)
    │       │
    │       └── SQLite Metadata & Artifact Storage (`data/explainsomatic.db`)
    │
    ├── Objective 1 Adapter (`backend/app/services/objective1_adapter.py`)
    │       ├── Dual-Stream CNN-Transformer (`core/models.py`)
    │       │     ├── Stream A: CNN Pileup Evidence Encoder (5 channels x 64 reads x 21bp)
    │       │     └── Stream B: Transformer Context Encoder (6 layers, 8 heads, +-150bp)
    │       ├── Cross-Attention Fusion (`model.fusion`)
    │       ├── Grad-CAM Feature Attribution (`core/gradcam.py`)
    │       └── Safe Checkpoint Loader (`backend/app/services/checkpoint_service.py`)
    │
    ├── Objective 2 Reserved Adapter (`backend/app/services/objective2_adapter.py`)
    │       ├── Dedicated Extensible Interface (`get_status()`, `get_capabilities()`)
    │       └── Truthful Status Contract (`not_configured`)
    │
    ├── Objective 3 Pipeline Adapter (`backend/app/services/objective3_adapter.py`)
    │       ├── Pipeline Coordinator (`core/pipeline.py`)
    │       ├── Calibrated Variant Caller (`core/variant_caller.py`, threshold: 0.4485)
    │       ├── ALT Allele Consensus Resolver (`core/allele_resolver.py`)
    │       ├── Explainability Synthesizer (`core/explain.py`)
    │       ├── Assembly-Aware External Annotation (`backend/app/services/annotation_service.py`)
    │       └── Clinician Report Generator (`backend/app/services/report_service.py`)
    │
    └── Artifact & Export Services (`data/outputs`)
```

---

## 2. Key Modules & Technical Implementation

### 2.1 Preserved Core Modules (`core/`)
All original research code from `ExplainSomatic-main.zip` and `ExplainSomatic-main  obj 3.zip` is preserved in `core/` unmodified:
- `models.py`: Dual-stream `ExplainSomaticModel` and baseline ablations `CNNOnlyModel`, `TransformerOnlyModel`.
- `candidate_generation.py`: Candidate somatic locus discovery from tumour BAM reads.
- `real_data.py`: Pileup and context tensor extraction, HDF5 caching.
- `losses.py`: VAF-aware focal loss.
- `train_production.py`: Training loop, evaluation, and threshold calibration.
- `gradcam.py`: Convolutional feature attribution with target class handling.
- `variant_caller.py`: Checkpoint-driven forward pass and calibrated decision cutoff.
- `allele_resolver.py`: Extraction of ALT base and multiallelic flag from pileup alignments.
- `explain.py`: Grad-CAM pileup summarization and sequence cross-attention extraction.
- `annotate.py`: NCBI ClinVar integration and COSMIC/OncoKB stubs.
- `report.py`: `ReportData` data contract and HTML rendering.

### 2.2 Backend Services (`backend/app/services/`)
- `checkpoint_service.py`: Safely deserializes PyTorch checkpoints using `weights_only=True`, validates cryptographic SHA-256 signatures, verifies layer and tensor shape compatibility, and caches models in memory.
- `job_service.py`: Persistent asynchronous job management with SQLite stage tracking across 8 distinct phases:
  1. Validating inputs
  2. Generating candidates
  3. Extracting features
  4. Loading model
  5. Running inference
  6. Generating explanations
  7. Annotating variants
  8. Generating report
- `objective1_adapter.py`: Interfaces with the dual-stream neural network for inference and Grad-CAM generation.
- `objective2_adapter.py`: Reserved interface for tumour-only somatic calling, maintaining `status: not_configured` without fabricating mock weights.
- `objective3_adapter.py`: Orchestrates the five deterministic stages of Objective 3.
- `annotation_service.py`: Queries NCBI ClinVar using assembly-aware fields (`chrpos38` / `chrpos37`) with network timeout resilience.
- `report_service.py`: Produces clinician-facing HTML reports with embedded Grad-CAM base64 PNGs and research disclaimers.

### 2.3 Cross-Platform Compatibility (`backend/app/utils/pysam_compat.py`)
Native `pysam` depends on POSIX C headers and does not compile on Windows without specialized toolchains. The `pysam_compat` shim:
- Dynamically uses native `pysam` when installed (Linux, Docker, Colab).
- Transparently provides pure-Python `AlignmentFile` and `FastaFile` readers on Windows environments, injecting `pysam` into `sys.modules` so existing scientific modules run without modifications.
- Truthfully reports `"pysam_native": false, "pysam_backend": "pure_python_compat"` via `/api/system/status`.

---

## 3. Data Flow and API Contracts

1. **Upload & Submission:** Researcher uploads sequencing files or selects benchmark evaluation.
2. **Persistence:** SQLite assigns a UUID `job_id`, records input file hashes, and queues the job.
3. **Inference:** Candidate loci are evaluated against `best.pt` using calibrated decision threshold `0.4485`.
4. **Attribution:** Grad-CAM produces a $(64 \times 21)$ attribution grid; cross-attention produces a 301-bp context attribution curve.
5. **Annotation:** NCBI ClinVar is queried for each locus.
6. **Reporting:** Self-contained HTML report is rendered and registered as a persistent artifact.
7. **Frontend Presentation:** React dashboard retrieves structured JSON via REST API and renders interactive charts and heatmaps.

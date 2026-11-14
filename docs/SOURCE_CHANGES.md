# ExplainSomatic Source Preservation and Change Record

## 1. Overview and Archive Audit

Three input archives were evaluated:
1. `ExplainSomatic-main.zip` (Original base repository)
2. `ExplainSomatic-main  obj 3.zip` (Objective 3 pipeline extensions)
3. `best.pt.zip` (Trained model checkpoint archive)

### Cryptographic File Identity Comparison
Every duplicate file shared between `ExplainSomatic-main.zip` and `ExplainSomatic-main  obj 3.zip` was verified by computing SHA-256 hashes on the raw uncompressed bytes:

| File Name | `ExplainSomatic-main.zip` SHA-256 | `ExplainSomatic-main obj 3.zip` SHA-256 | Status |
|---|---|---|---|
| `ExplainSomatic_Colab.ipynb` | `728c7188e7af...` | `728c7188e7af...` | Identical (Byte-for-byte) |
| `SESSION_REPORT.pdf` | `b733977d86d6...` | `b733977d86d6...` | Identical (Byte-for-byte) |
| `TECHNICAL_REFERENCE.pdf` | `4a495cbce43b...` | `4a495cbce43b...` | Identical (Byte-for-byte) |
| `candidate_generation.py` | `a595358d0ae5...` | `a595358d0ae5...` | Identical (Byte-for-byte) |
| `gradcam.py` | `68600cb35f21...` | `68600cb35f21...` | Identical (Byte-for-byte) |
| `losses.py` | `1b0ec9e47c04...` | `1b0ec9e47c04...` | Identical (Byte-for-byte) |
| `models.py` | `b3083094dad1...` | `b3083094dad1...` | Identical (Byte-for-byte) |
| `real_data.py` | `7708bac07fde...` | `7708bac07fde...` | Identical (Byte-for-byte) |
| `repair_vaf.py` | `f364d0916f1d...` | `f364d0916f1d...` | Identical (Byte-for-byte) |
| `train_production.py` | `e895e9663c64...` | `e895e9663c64...` | Identical (Byte-for-byte) |

### Objective 3 Unique Files (Preserved in `core/`)
- `allele_resolver.py` (7,150 bytes) — ALT allele determination from pileup alignment reads.
- `annotate.py` (7,599 bytes) — External variant annotation (live NCBI ClinVar, stubs for COSMIC/OncoKB).
- `explain.py` (4,606 bytes) — Grad-CAM pileup summarization & cross-attention context extraction.
- `pipeline.py` (5,923 bytes) — High-level pipeline coordinator.
- `report.py` (12,583 bytes) — Structured `ReportData` generator and HTML report renderer.
- `OBJECTIVE3_ARCHITECTURE.md` (6,644 bytes) — Objective 3 architectural roadmap and contracts.
- `README.md` (6,416 bytes) — Objective 3 technical readme.
- `requirements.txt` (885 bytes) — Pinned core dependencies.

---

## 2. Source Preservation Strategy

All 19 original research files and notebooks are preserved in `core/` unmodified.
No scientific modules were refactored or deleted. Instead, an adapter pattern is implemented in `backend/app/services/`:

1. `backend/app/services/checkpoint_service.py`:
   - Inspects, verifies, and loads PyTorch checkpoints safely using `weights_only=True`.
   - Reuses models in memory; caches verified checkpoints.
2. `backend/app/services/objective1_adapter.py`:
   - Adapts `models.ExplainSomaticModel`, `candidate_generation.py`, and `real_data.py`.
3. `backend/app/services/objective2_adapter.py`:
   - Dedicated extensible adapter for Objective 2 (Tumour-only & low-VAF).
   - Truthfully reports status: `not_configured`.
4. `backend/app/services/objective3_adapter.py`:
   - Wires `core.pipeline`, `core.variant_caller`, `core.allele_resolver`, `core.explain`, `core.annotate`, and `core.report`.
5. `backend/app/utils/pysam_compat.py`:
   - Provides seamless cross-platform fallback for environments (such as Windows without C compiler toolchains) where native C-extension `pysam` cannot be built, ensuring full API, smoke test, and end-to-end execution without crashes.
   - When native `pysam` is installed (Linux, Docker, Colab), native `pysam` is used directly.

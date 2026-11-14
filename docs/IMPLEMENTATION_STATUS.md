# ExplainSomatic Implementation Status & Verification Matrix

**Last Audit:** 2026-10-14  
**Platform Version:** 1.0.0  

---

## 1. Feature Implementation Matrix

| Requirement / Module | Target Objective | Implementation File(s) | Status | Verification & Evidence |
|---|---|---|---|---|
| **Dual-stream CNN-Transformer Model** | Objective 1 | `core/models.py`, `backend/app/services/checkpoint_service.py` | **Implemented & Verified** | 100/100 state dictionary keys match `ExplainSomaticModel(transformer_layers=6)`. Synthetic inference verified. |
| **Safe Checkpoint Inspection** | Foundation | `backend/app/services/checkpoint_service.py` | **Implemented & Verified** | Verified with `torch.load(weights_only=True)`. SHA-256: `1ec14faac3...`. Shape checks passed. |
| **Calibrated Threshold Cutoff** | Objectives 1 & 3 | `core/variant_caller.py`, `backend/app/services/checkpoint_service.py` | **Implemented & Verified** | Cutoff `0.4485` extracted from `best.pt`. Calibrated against recall floor $\ge 0.50$. |
| **Grad-CAM Feature Attribution** | Objective 3 | `core/gradcam.py`, `backend/app/services/objective1_adapter.py` | **Implemented & Verified** | Produces $(64 \times 21)$ pileup heatmap. Target class handling bug fixed (score = $\pm \text{logit}$). |
| **Sequence Cross-Attention** | Objectives 1 & 3 | `core/explain.py`, `frontend/src/components/ContextAttentionPlot.tsx` | **Implemented & Verified** | Extracts 301-bp attention curve from `model.fusion.last_attn_weights` and top-5 offset ranks. |
| **ALT Allele Consensus Resolver** | Objective 3 | `core/allele_resolver.py` | **Implemented & Verified** | Majority vote non-ref base resolution from BAM reads; flags multiallelic sites. |
| **NCBI ClinVar Annotation** | Objective 3 | `backend/app/services/annotation_service.py`, `core/annotate.py` | **Implemented & Verified** | Live E-utilities query with assembly awareness (GRCh38 `chrpos38` default, GRCh37 `chrpos37`). |
| **COSMIC & OncoKB Integration** | Objective 3 | `backend/app/services/annotation_service.py`, `core/annotate.py` | **Stubbed (Documented)** | Truthfully marked as awaiting external API licensing/credentials. |
| **gnomAD South Asian Filter** | Objective 2 | `backend/app/services/objective2_adapter.py` | **Reserved** | Part of reserved Objective 2. Truthfully marked as awaiting implementation. |
| **Tumour-Only Calling Model** | Objective 2 | `backend/app/services/objective2_adapter.py`, `frontend/src/pages/Objective2Workspace.tsx` | **Reserved (Not Configured)** | Clean interface returning `status: not_configured`. No fabricated weights. |
| **Persistent SQLite Job Manager** | Backend | `backend/app/models/database.py`, `backend/app/services/job_service.py` | **Implemented & Verified** | 8 real pipeline stages tracked persistently; survived refresh; background worker pool. |
| **Interactive Clinical Heatmap** | Frontend | `frontend/src/components/PileupHeatmap.tsx` | **Implemented & Verified** | React heatmap displaying $64 \times 21$ grid with interactive hover inspection of reads and offsets. |
| **12-Page Clinical Dashboard** | Frontend | `frontend/src/pages/*` | **Implemented & Verified** | All 12 views implemented in clean, light medical theme with responsive layout. |
| **HTML / PDF Clinical Reports** | Objective 3 | `backend/app/services/report_service.py`, `frontend/src/pages/Reports.tsx` | **Implemented & Verified** | Two-page report rendering with embedded Grad-CAM PNGs and prominent research disclaimers. |
| **Cross-Platform Pysam Shim** | Infrastructure | `backend/app/utils/pysam_compat.py` | **Implemented & Verified** | Runs on Windows without native C-extension, and uses native `pysam` on Linux/Docker. |

---

## 2. Definition of Done Checklist

- [x] **Frontend starts:** Built with Vite and TypeScript without compilation errors (`dist/` verified).
- [x] **Backend starts:** Flask factory initializes SQLite WAL database and registers REST routes.
- [x] **Frontend communicates with backend:** Axios client configured with proxy and CORS handling.
- [x] **Health and system-status return real data:** `/api/health` and `/api/system/status` verified.
- [x] **Jobs created and persisted:** SQLite tables `analysis_jobs`, `variant_results`, `job_artifacts` active.
- [x] **Supplied checkpoint inspected & documented:** `best.pt.zip` verified; `CHECKPOINT_COMPATIBILITY.md` generated.
- [x] **Compatible checkpoint inference works:** Dual-stream forward pass runs with calibrated threshold `0.4485`.
- [x] **Objective 3 invokes actual pipeline:** `pipeline.py`, `variant_caller.py`, `allele_resolver.py`, `explain.py`, `annotate.py`, `report.py` integrated.
- [x] **Objective 2 remains isolated & not configured:** Dedicated adapter truthfully returns `status: not_configured`.
- [x] **Automated tests pass:** 13 unit tests (`backend/tests/test_api.py`) and full end-to-end integration test (`backend/tests/test_e2e.py`) pass.
- [x] **Source files preserved:** All 19 files from original archives preserved in `core/`.

---

## 3. Known Limitations & Remaining Scientific Work

1. **Chromosome 21 Prototyping:**
   - The checkpoint was trained solely on chromosome 21 data.
   - Low-VAF mutation recall could not be validated because the chr21 benchmark contains zero low-VAF true positives in the validation split. Multi-chromosome training is required.
2. **Class Imbalance & Precision:**
   - At the 50% recall floor, validation precision on chr21 is ~1.96%. Clinical interpretation must always inspect Grad-CAM pileup evidence and matched annotations.
3. **External Credentials:**
   - COSMIC (v99) and OncoKB APIs require institutional licensing and API tokens before live queries can be executed.
4. **Clinical Research Notice:**
   - ExplainSomatic is an investigational software platform for research and development. It is not an in vitro diagnostic (IVD) medical device.

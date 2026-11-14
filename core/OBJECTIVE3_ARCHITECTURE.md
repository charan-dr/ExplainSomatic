# Objective 3 — Architecture and Project Roadmap

## 1. Where the project stands (from the code, TECHNICAL_REFERENCE and SESSION_REPORT)

| Objective | Status | Evidence / what is open |
|---|---|---|
| **1. Dual-stream CNN+Transformer** | Built and trained on chr21 | Fusion model trains end to end; high-VAF recall 0.875–1.0. Open: only ~96 val positives (wide uncertainty), pileup width 21 vs DeepVariant's 221, one chromosome, SNV-only (no indels), F1 target (>0.92) not yet reached; precision still low. |
| **2. Tumour-only + low-VAF** | Half built | VAF-aware loss (5x) implemented. **gnomAD South Asian filter not built.** Low-VAF is unmeasurable: chr21 has 11 low-VAF truth variants total (10 train, 0 val). Needs chr20 or more chromosomes. Recall target (>0.85 in the 1–5% tier) untested. |
| **3. Explainable clinician report** | Grad-CAM only | `gradcam.py` works. Cross-attention weights are saved but unused. No ALT-allele identity, no annotation, no report, no inference wrapper. **This document.** |
| **Backend** | Not started | Blocked on the Objective 3 output contract (`ReportData`), now defined. |

Also open project-wide: PERMED-01 comparison vs DeepSomatic (not started), usability study with clinicians (not started), reproducible environment (`requirements.txt`, no `data_sim.py` in repo although `models.py` and `gradcam.py` `__main__` blocks import it).

## 2. Key architectural decision

**Objective 3 is not a third model.** It adds zero trainable parameters. It is a deterministic layer that consumes what Objectives 1 and 2 already produce:

- `best.pt`: weights + `calibrated_threshold` + `calibrated_val_metrics`
- the model's internals: Stream A feature map (Grad-CAM) and `fusion.last_attn_weights`
- the same tensor extraction (`real_data.extract_pileup_and_context`) used in training

No existing file (`models.py`, `losses.py`, `train_production.py`, `real_data.py`, `gradcam.py`) was modified.

## 3. Data flow

```
 site (chrom, pos0, ref_base)  +  BAM  +  reference FASTA  +  best.pt
        │
        ▼
 variant_caller.py   tensors → probability → call at CALIBRATED threshold   [Obj 1+2 interface]
        │
        ├──► allele_resolver.py   which ALT base (re-reads BAM; tensor only stores match/mismatch)
        │
        ├──► explain.py           Grad-CAM heatmap + cross-attention, top-k reads / context offsets
        │                          (one forward+backward pass yields both)
        ├──► annotate.py          ClinVar (live) | COSMIC (stub) | OncoKB (stub), same interface
        ▼
 report.py   build_report_data() → ReportData (JSON)  ──► BACKEND CONTRACT
             render_html()       → self-contained HTML (→ PDF later)
        ▲
 pipeline.py  load_context() once; generate_report() per site; generate_batch_report() per sample
```

## 4. Contracts

**Input (to Objective 3):** `best.pt` from `train_production.py`, an indexed BAM, indexed reference FASTA, and candidate sites (0-based `chrom, pos, ref_base`, the output of `candidate_generation.py`).

**Output (to backend):** `ReportData.to_dict()`: flat, JSON-safe: `variant_key, chrom, pos_1based, ref, alt, depth, alt_count, vaf, is_low_vaf, probability, is_variant_call, decision_threshold, model_val_metrics, top_reads, top_context_offsets, is_multiallelic, annotation_sources[], any_clinically_flagged, generated_at_utc`.

Coordinate boundary: everything internal is 0-based; `AlleleCall.variant_key()` / annotation use 1-based. The +1 happens in one place only.

## 5. Gaps found while designing (and how each is handled)

1. **ALT base was never recorded.** Channel 0 holds match/mismatch only. `allele_resolver.py` re-reads the BAM with the same read filters as `candidate_generation.py`. Heuristic majority vote; multiallelic sites flagged.
2. **`CachedSomaticDataset` hides `chrom`/`pos`** although the .h5 stores them. Not needed by the current pipeline (it works from sites), but needed if you want to report straight from cached test splits. Small change to `real_data.py`: return them in `__getitem__`.
3. **COSMIC and OncoKB need registration/keys.** Interfaces and stubs exist; ClinVar works now. Register for both; only `_query()` needs filling.
4. **ClinVar query uses `chrpos37`.** The project uses GRCh38. Must change to the GRCh38 field (`chrpos38`) before trusting results. **Verify against a known variant.**
5. **Report's validation numbers will be weak.** Current calibrated precision is low; the report prints the real metrics rather than hiding them. Improve Objectives 1/2 for a better report.

## 6. Testing status

Run and passing here (no torch/pysam needed): `allele_resolver`, `annotate` (stub path + network-failure handling), `variant_caller` (decision logic), `report` (JSON + HTML render, screenshot-checked), `pipeline` (stage wiring with stubs).
**Not run here (torch/pysam unavailable in this sandbox):** `explain_call()`, `load_model()`, `call_variant_from_site()`, `resolve_alt_allele()` against a real BAM, live ClinVar. First thing to do in Colab: run `generate_report()` on one known SEQC2 truth variant and one known negative.

## 7. Remaining work for Objective 3

1. Colab integration test on real checkpoint/BAM (above); fix whatever breaks.
2. Switch ClinVar to GRCh38 and validate on known variants.
3. Get COSMIC + OncoKB tokens; implement `_query()`.
4. Plain-language pass on report text; shrink to the "two-page" target for multi-variant reports (batch summary page + per-variant pages).
5. PDF export (weasyprint or wkhtmltopdf on the HTML).
6. Usability study: 2 clinical stakeholders interpret the report unaided (the objective's actual success metric).
7. Add cross-attention context plot to the report (data already produced).

## 8. Backend plan (after Objective 3)

- **FastAPI**, one process; `load_context()` at startup (model + BAM + FASTA held open).
- `POST /samples` upload/register BAM + checkpoint choice → job id (inference is slow; use a background worker, e.g. RQ/Celery or FastAPI BackgroundTasks first).
- `GET /samples/{id}/variants` → list of `ReportData` (called positives only).
- `GET /variants/{key}/report?format=json|html|pdf`.
- Storage: SQLite/Postgres for jobs + `ReportData` JSON; filesystem/S3 for BAMs and HTML/PDF.
- Config for annotator tokens via environment variables; never in code.
- Hard requirement before exposure: patient genomic data → authentication, encryption at rest, audit log; decide data-residency before any hospital pilot.
- Dockerfile with pinned torch/pysam (pysam needs samtools libs); GPU optional (inference of positives only is cheap on CPU).

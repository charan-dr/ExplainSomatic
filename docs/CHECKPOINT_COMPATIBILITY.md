# ExplainSomatic Checkpoint Compatibility Report

**Evaluation Date:** 2026-10-14  
**Evaluated Artifact:** `best.pt.zip`  
**Evaluation Target:** ExplainSomatic Dual-Stream CNN-Transformer (Objective 1 & Objective 3)

---

## 1. Executive Summary

The supplied model archive `best.pt.zip` was inspected, extracted safely, verified cryptographically, and evaluated against the architecture definitions in `models.py`, `variant_caller.py`, and `pipeline.py`.

The checkpoint is a **fully valid PyTorch training state dictionary archive** produced by `train_production.py`. It is **100% compatible** with the primary dual-stream architecture `ExplainSomaticModel(transformer_layers=6)`.

- **Safe Deserialization:** Successfully verified with `torch.load(weights_only=True)`.
- **Parameter Match:** 100 out of 100 tensors match with exact shape, name, and dtype parity (0 missing keys, 0 unexpected keys).
- **Calibrated Decision Threshold:** Present in checkpoint (`0.4485`), calibrated against a minimum recall target floor of `0.50`.
- **Explainability Readiness:** Compatible with Grad-CAM pileup attribution (`gradcam.py`) and cross-attention sequence context extraction (`explain.py`).

---

## 2. Checkpoint Provenance and Cryptographic Verification

| Property | Value |
|---|---|
| **Archive Filename** | `best.pt.zip` |
| **Internal Archive Prefix** | `best/` (PyTorch v1.6+ zip container standard) |
| **Archive File Size** | 4,616,518 bytes (4.40 MB) |
| **Extracted Serialization Files** | `best/data.pkl` (43,870 bytes), 379 tensor storage chunks (`best/data/0` .. `378`), `.storage_alignment`, `byteorder`, `version` |
| **SHA-256 Checksum** | `1ec14faac3fa60a2abe7412c74671bb693e657d327606e383dfa325911b89015` |
| **PyTorch Serialization Format** | TorchScript Zip File / ZipArchive containing pickled state dictionary |
| **Deserialization Safety** | `weights_only=True` compatible (no arbitrary code execution risk) |

---

## 3. Metadata & Training State Inspection

The checkpoint contains the complete training session state saved by `train_production.py`:

```json
{
  "epoch": 3,
  "best_metric": 0.034593719198588786,
  "calibrated_threshold": 0.4484788179397583,
  "calibration_floor_met": true,
  "min_recall_target": 0.5,
  "calibrated_val_metrics": {
    "overall": {
      "precision": 0.019623875715453803,
      "recall": 0.5,
      "f1": 0.037765538945712045,
      "n": 28696
    },
    "low_vaf_recall": null,
    "high_vaf_recall": 0.5,
    "n_low_vaf": 0,
    "n_high_vaf": 96,
    "threshold": 0.4484788179397583
  }
}
```

### Key Training State Observations
1. **Epoch count:** `epoch = 3` (4 full training epochs completed, 0-indexed).
2. **Optimizer State:** Full AdamW optimizer state is preserved (2 parameter groups with momentum buffers).
3. **Scheduler State:** CosineAnnealingLR state preserved.
4. **Calibrated Threshold:** `0.4485`. The model does not use a naive `0.50` cutoff. Instead, threshold calibration was executed on the validation split subject to a clinical safety constraint (`min_recall >= 0.50`).
5. **Validation Set Limitations:**
   - Evaluated on chromosome 21 (`n = 28,696` validation candidates).
   - High-VAF variants: 96 true positive sites, recall = 50.0%.
   - Low-VAF variants (VAF < 0.05): 0 true positive validation sites on chr21 (`n_low_vaf = 0`). Consequently, `low_vaf_recall` is mathematically undefined (`NaN`/`null`).
   - Precision is `1.96%`, reflecting the severe class imbalance of somatic calling and single-chromosome prototyping.

---

## 4. Architecture Compatibility Matrix

| Candidate Architecture | Parameter Count | Key Match | Status | Rationale / Error |
|---|---|---|---|---|
| **ExplainSomaticModel (num_layers=6)** | **377,281** | **100/100 keys (100%)** | **EXACT MATCH (VERIFIED)** | Full dual-stream architecture with 6 Transformer encoder layers, 8 heads, 4 fusion heads, and 2-layer MLP head. |
| ExplainSomaticModel (num_layers=4) | 311,937 | 76/100 keys | Incompatible | Missing layers 4 and 5 in Transformer encoder. |
| ExplainSomaticModel (num_layers=2) | 246,593 | 52/100 keys | Incompatible | Missing layers 2, 3, 4, and 5 in Transformer encoder. |
| CNNOnlyModel | 46,273 | 12/100 keys | Incompatible | Lacks Stream B and CrossAttentionFusion modules. |
| TransformerOnlyModel | 339,265 | 76/100 keys | Incompatible | Lacks Stream A CNN pileup encoder and CrossAttentionFusion. |

---

## 5. Inference & Explainability Verification

A synthetic verification test was executed with controlled tensor inputs matching the real sequencing pipelines:

1. **Input Tensors:**
   - Pileup tensor: `(batch=1, channels=5, reads=64, width=21)`
   - Context tokens: `(batch=1, ctx_len=301)` representing a $\pm 150\text{ bp}$ reference window.
2. **Inference Output:**
   - Logit: Finite scalar float (`-13.6306` on synthetic noise).
   - Calibrated sigmoid probability: `0.0000`.
   - Threshold decision: Correctly evaluated as `False` against threshold `0.4485`.
3. **Grad-CAM Pileup Attribution (`gradcam.py`):**
   - Hooked to Stream A's final convolutional layer (`model.stream_a.last_feature_map`).
   - Produces a normalized $(64 \times 21)$ pileup heatmap with values in $[0.0, 1.0]$.
   - Target-class gradient handling: Supports `target_class=1` (variant evidence) and `target_class=0` (reference evidence via $-1 \times \text{logit}$).
4. **Sequence Cross-Attention Extraction (`explain.py`):**
   - Extracted from `model.fusion.last_attn_weights`.
   - Generates normalized 301-bp attention curve and identifies top-5 attribution offsets.

---

## 6. Clinical & Research Caveats

1. **Research Prototype Only:** The checkpoint was trained on chromosome 21 data. It must never be used as a standalone diagnostic tool for clinical patient care.
2. **Low-VAF Generalization:** Low-VAF mutation recall could not be measured on chr21 validation due to absence of low-VAF truth labels on this chromosome. Multi-chromosome training is required before low-VAF claims are validated.
3. **Class Imbalance:** Precision at the 50% recall floor is ~1.96%. Clinical review should always cross-reference Grad-CAM pileups, alignment evidence, and ClinVar/COSMIC annotations.

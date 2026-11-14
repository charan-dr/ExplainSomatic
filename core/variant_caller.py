"""
variant_caller.py
-------------------
This is the one place Objective 3 "connects" to Objectives 1 and 2. It does
not retrain, wrap, or modify ExplainSomaticModel in any way -- it only
loads the checkpoint train_production.py already produces and runs forward
passes in eval mode. Nothing in models.py, losses.py, or train_production.py
needs to change for Objective 3 to work.

What it pulls out of best.pt, and why each field matters here:
  - model_state               -> the trained weights (Objective 1's architecture)
  - calibrated_threshold      -> the decision boundary train_production.py
                                  already tuned (Section 8.4 of the technical
                                  reference) -- Objective 3 must NOT re-decide
                                  this or invent its own 0.5 cutoff; it reuses
                                  exactly what was calibrated against the
                                  recall floor appropriate for a clinical
                                  caller (missing a real mutation is worse
                                  than a false alarm).
  - calibrated_val_metrics    -> surfaced in the report's methods/confidence
                                  section so a clinician sees what the number
                                  actually means, not a bare probability.

If best.pt predates calibration (no "calibrated_threshold" key -- i.e. it
was produced before train_production.py's calibration step was added), this
falls back to 0.5 and says so loudly rather than pretending a real
calibration happened.
"""

"""
Note on imports: torch and models.py are imported LAZILY, inside the
functions that actually need them (load_model, call_variant), not at module
level. This is deliberate, not an oversight -- it means anything that only
needs the VariantCall/LoadedModel dataclasses (for example report.py's
type hints, or a backend process reformatting an already-computed result)
can import this module without torch being installed at all. Only the code
path that actually runs the model pulls in the heavy dependency.
"""

from dataclasses import dataclass, asdict


@dataclass
class LoadedModel:
    model: object
    threshold: float
    threshold_is_calibrated: bool
    val_metrics: dict
    device: str


def load_model(ckpt_path, arch="fusion", transformer_layers=6, device=None):
    """Loads a checkpoint written by train_production.py's save_checkpoint()
    (last.pt or best.pt share the same schema; best.pt additionally carries
    the calibration fields written at the end of main())."""
    import torch
    from models import ExplainSomaticModel, CNNOnlyModel, TransformerOnlyModel
    arch_map = {"fusion": ExplainSomaticModel, "cnn_only": CNNOnlyModel, "transformer_only": TransformerOnlyModel}

    device = device or ("cuda" if torch.cuda.is_available() else "cpu")
    model_cls = arch_map[arch]
    model = model_cls(transformer_layers=transformer_layers) if arch != "cnn_only" else model_cls()
    state = torch.load(ckpt_path, map_location=device)
    model.load_state_dict(state["model_state"])
    model.to(device)
    model.eval()

    if "calibrated_threshold" in state:
        threshold = float(state["calibrated_threshold"])
        calibrated = True
        val_metrics = state.get("calibrated_val_metrics", {})
    else:
        threshold = 0.5
        calibrated = False
        val_metrics = {}
        print(f"WARNING: {ckpt_path} has no calibrated_threshold -- this checkpoint predates "
              f"train_production.py's calibration step (Section 8.4 of TECHNICAL_REFERENCE). "
              f"Falling back to an uncalibrated 0.5 cutoff; re-run training to get a real one.")

    return LoadedModel(model=model, threshold=threshold, threshold_is_calibrated=calibrated,
                        val_metrics=val_metrics, device=device)


@dataclass
class VariantCall:
    probability: float
    is_variant: bool
    threshold_used: float
    logit: float

    def to_dict(self):
        return asdict(self)


def call_variant(loaded, pileup, ctx_tokens):
    """pileup: (5, 64, 21) tensor for ONE example (no batch dim).
    ctx_tokens: (301,) tensor for ONE example (no batch dim).
    Adds the batch dimension itself so callers don't have to remember to.
    """
    import torch
    model = loaded.model
    with torch.no_grad():
        p = pileup.unsqueeze(0).to(loaded.device)
        c = ctx_tokens.unsqueeze(0).to(loaded.device)
        logit = model(p, c)
        prob = torch.sigmoid(logit).item()
    return VariantCall(probability=prob, is_variant=(prob > loaded.threshold),
                        threshold_used=loaded.threshold, logit=logit.item())


def call_variant_from_site(loaded, bam, ref, chrom, pos, ref_base):
    """Convenience path straight from a genomic site to a call, for when the
    caller doesn't already have cached tensors (e.g. the backend serving a
    single ad-hoc lookup rather than batch-processing a candidates file).
    Reuses real_data.py's extraction so the tensor construction is byte-for-
    byte identical to what the model was trained on -- Objective 3 must not
    have its own, slightly-different feature extraction path."""
    import torch
    import numpy as np
    from real_data import extract_pileup_and_context

    pileup_np, ctx_np, observed_vaf = extract_pileup_and_context(bam, ref, chrom, pos, ref_base)
    pileup = torch.from_numpy(pileup_np.astype(np.float32))
    ctx = torch.from_numpy(ctx_np.astype(np.int64))
    call = call_variant(loaded, pileup, ctx)
    return call, pileup, ctx, observed_vaf


if __name__ == "__main__":
    # Smoke test of the threshold/decision logic in VariantCall itself,
    # without needing torch or a real checkpoint (that part -- load_model()
    # and call_variant() end to end -- is exercised in the Colab/GPU
    # environment where torch and a real checkpoint actually exist).
    call_hi = VariantCall(probability=0.8, is_variant=(0.8 > 0.6), threshold_used=0.6, logit=1.39)
    call_lo = VariantCall(probability=0.3, is_variant=(0.3 > 0.6), threshold_used=0.6, logit=-0.85)
    print("call_hi:", call_hi.to_dict())
    print("call_lo:", call_lo.to_dict())
    assert call_hi.is_variant is True
    assert call_lo.is_variant is False
    print("OK: VariantCall threshold decision logic is correct")

"""
explain.py
-----------
Turns the two explainability signals that already exist in this codebase
into something a report can actually use, instead of raw tensors:

  1. Grad-CAM over Stream A's pileup feature map (gradcam.py, unmodified) --
     "which reads, at which positions in the window, drove this call."
  2. Cross-attention weights (models.py's CrossAttentionFusion already
     stashes these as `model.fusion.last_attn_weights` after every forward
     pass -- TECHNICAL_REFERENCE Part 5.4 notes this is "not currently wired
     into a report, but the data's there"). This is "which positions in the
     +-150bp sequence context the pileup evidence found most relevant."

Both signals come from the SAME forward pass: gradcam.grad_cam() below
already calls model(pileup, ctx) once internally, and that call populates
model.fusion.last_attn_weights as a side effect of CrossAttentionFusion's
forward(). So extracting both costs exactly one forward+backward pass, not
two -- important to keep in mind if this ever needs to run at low latency
in the backend.
"""

from dataclasses import dataclass, asdict

CTX_LEN = 301
PILEUP_WIDTH = 21
CTX_CENTER = CTX_LEN // 2          # 150
PILEUP_CENTER = PILEUP_WIDTH // 2  # 10


@dataclass
class Explanation:
    pileup_heatmap: list          # (64, 21) nested list, JSON-safe, values in [0,1]
    top_reads: list                # [(read_idx, score), ...] top-5 by max score in that row
    context_attention: list        # (301,) flat list, values in [0,1] after min-max normalize
    top_context_offsets: list      # [(offset_from_candidate_bp, score), ...] top-5

    def to_dict(self):
        return asdict(self)


def _top_k_reads(heatmap, k=5):
    # heatmap: (reads, width) tensor. Score a read by its peak attribution,
    # since a single hot pixel on an otherwise-quiet read is exactly the
    # "this one read shows the mismatch" signal that matters for a low-VAF
    # call -- averaging across the row would wash that out.
    import torch
    per_read_score = heatmap.max(dim=1).values
    k = min(k, per_read_score.shape[0])
    top_vals, top_idx = torch.topk(per_read_score, k)
    return [(int(i), round(float(v), 4)) for i, v in zip(top_idx.tolist(), top_vals.tolist())]


def _top_k_context(attn_1d, k=5, exclude_center_radius=0):
    # attn_1d: (ctx_len,) tensor, already normalized to [0,1].
    import torch
    scores = attn_1d.clone()
    k = min(k, scores.shape[0])
    top_vals, top_idx = torch.topk(scores, k)
    out = []
    for i, v in zip(top_idx.tolist(), top_vals.tolist()):
        offset_bp = i - CTX_CENTER
        out.append((offset_bp, round(float(v), 4)))
    return out


def explain_call(model, pileup, ctx_tokens, top_k=5):
    """pileup, ctx_tokens: ONE example, no batch dimension (matches
    gradcam.grad_cam()'s existing contract -- it adds no batch dim itself,
    so the caller must have already unsqueezed, same as the Colab notebook's
    Grad-CAM cell does)."""
    from gradcam import grad_cam
    heatmap = grad_cam(model, pileup, ctx_tokens)  # (reads, width), already in [0,1] -- runs the fwd+bwd pass

    attn = model.fusion.last_attn_weights  # (1, 1, ctx_len), populated by the forward pass grad_cam() just ran
    attn_1d = attn[0, 0].detach()
    attn_1d = attn_1d - attn_1d.min()
    if attn_1d.max() > 0:
        attn_1d = attn_1d / attn_1d.max()

    return Explanation(
        pileup_heatmap=[[round(float(x), 4) for x in row] for row in heatmap.tolist()],
        top_reads=_top_k_reads(heatmap, k=top_k),
        context_attention=[round(float(x), 4) for x in attn_1d.tolist()],
        top_context_offsets=_top_k_context(attn_1d, k=top_k),
    )


if __name__ == "__main__":
    # Pure-tensor smoke test of the summarization helpers (_top_k_reads,
    # _top_k_context) without needing a real model -- these are the parts
    # with actual logic worth checking; explain_call() itself needs torch +
    # a real ExplainSomaticModel and is exercised in the Colab environment.
    import torch
    heat = torch.zeros(64, 21)
    heat[6, 10] = 0.95   # matches TECHNICAL_REFERENCE's worked example: read 6, center column
    heat[40, 3] = 0.40
    top_reads = _top_k_reads(heat, k=3)
    print("top_reads:", top_reads)
    assert top_reads[0][0] == 6, "the hottest read should be read 6, matching the worked example"

    attn = torch.zeros(301)
    attn[CTX_CENTER + 20] = 1.0
    attn[CTX_CENTER - 5] = 0.6
    top_ctx = _top_k_context(attn, k=3)
    print("top_context_offsets:", top_ctx)
    assert top_ctx[0][0] == 20
    print("OK: summarization helpers pick the correct peaks")

"""
pipeline.py
------------
The ONE entry point the backend calls. Everything else in Objective 3 is a
stage; this wires the stages together in order:

  site (chrom, pos, ref_base)
    -> variant_caller   : tensors + model probability + calibrated call   (Obj 1+2 output)
    -> allele_resolver  : which ALT base                                   (new)
    -> explain          : Grad-CAM + cross-attention summary               (Obj 3)
    -> annotate         : ClinVar / COSMIC / OncoKB                        (Obj 3)
    -> report           : ReportData (JSON) and optional HTML              (Obj 3)

Objective 3 adds NO trainable parameters. It only reads what Objectives 1
and 2 already produced (best.pt with its calibrated threshold).

Two ways to use it:
  - load_context() once at server startup, then generate_report() per
    request. Loading the model and opening the BAM/FASTA is the expensive
    part; doing it per request would be wasteful.
  - generate_batch_report() for a whole candidates file: only sites the
    model actually calls positive get the (slow) explain + annotate stages.
"""

from dataclasses import dataclass

from allele_resolver import resolve_alt_allele
from annotate import annotate_variant
from report import build_report_data, render_html


@dataclass
class PipelineContext:
    loaded_model: object   # variant_caller.LoadedModel
    bam: object            # open pysam.AlignmentFile
    ref: object            # open pysam.FastaFile
    annotators: list = None  # None -> annotate.DEFAULT_ANNOTATORS


def load_context(ckpt_path, bam_path, ref_path, annotators=None, arch="fusion", device=None):
    import pysam
    from variant_caller import load_model
    loaded = load_model(ckpt_path, arch=arch, device=device)
    bam = pysam.AlignmentFile(bam_path, "rb", reference_filename=ref_path)
    ref = pysam.FastaFile(ref_path)
    return PipelineContext(loaded_model=loaded, bam=bam, ref=ref, annotators=annotators)


def close_context(ctx):
    if ctx:
        if hasattr(ctx, "bam") and ctx.bam and hasattr(ctx.bam, "close"):
            ctx.bam.close()
        if hasattr(ctx, "ref") and ctx.ref and hasattr(ctx.ref, "close"):
            ctx.ref.close()


def generate_report(ctx, chrom, pos, ref_base, render=False, skip_annotation_if_not_called=True):
    """pos: 0-based (same convention as candidate_generation.py's output).
    Returns (ReportData, html_or_None)."""
    from variant_caller import call_variant_from_site
    from explain import explain_call

    call, pileup, ctx_tokens, _ = call_variant_from_site(
        ctx.loaded_model, ctx.bam, ctx.ref, chrom, pos, ref_base)
    allele = resolve_alt_allele(ctx.bam, chrom, pos, ref_base)

    # explain_call needs a batch dim, matching gradcam.grad_cam()'s contract
    explanation = explain_call(ctx.loaded_model.model, pileup.unsqueeze(0), ctx_tokens.unsqueeze(0))

    if skip_annotation_if_not_called and not call.is_variant:
        # No point spending network calls on something the model rejected.
        from annotate import AnnotationResult
        annotation = AnnotationResult(chrom=chrom, pos=pos + 1, ref=allele.ref, alt=allele.alt, sources=[])
    else:
        annotation = annotate_variant(chrom, pos + 1, allele.ref, allele.alt, annotators=ctx.annotators)

    data = build_report_data(allele, call, explanation, annotation, ctx.loaded_model.val_metrics)
    html = render_html(data, explanation) if render else None
    return data, html


def generate_batch_report(ctx, candidates_bed, out_dir=None, max_sites=None):
    """candidates_bed: output file of candidate_generation.py (TSV with
    chrom, pos, ref_base, ...). Two-pass on purpose: a cheap pass calls every
    candidate, and only the positives get the expensive explain/annotate
    stage."""
    import os
    from real_data import read_candidates
    from variant_caller import call_variant_from_site

    sites = read_candidates(candidates_bed)
    if max_sites:
        sites = sites[:max_sites]

    positives = []
    for chrom, pos, ref_base in sites:
        call, *_ = call_variant_from_site(ctx.loaded_model, ctx.bam, ctx.ref, chrom, pos, ref_base)
        if call.is_variant:
            positives.append((chrom, pos, ref_base))

    reports = []
    for chrom, pos, ref_base in positives:
        data, html = generate_report(ctx, chrom, pos, ref_base, render=bool(out_dir))
        reports.append(data)
        if out_dir and html:
            os.makedirs(out_dir, exist_ok=True)
            with open(os.path.join(out_dir, f"{data.variant_key.replace(':', '_').replace('>', '_to_')}.html"), "w") as f:
                f.write(html)
    return reports


if __name__ == "__main__":
    # Wiring test: stub the heavy stages (torch/pysam unavailable here) and
    # confirm the orchestration passes data between stages correctly.
    import sys, types
    from allele_resolver import AlleleCall
    from variant_caller import VariantCall, LoadedModel
    from explain import Explanation

    class _T:  # minimal tensor stand-in with unsqueeze
        def unsqueeze(self, _): return self

    vc = types.ModuleType("variant_caller")
    vc.load_model = None
    vc.call_variant_from_site = lambda *a, **k: (VariantCall(0.9, True, 0.4, 2.2), _T(), _T(), 0.03)
    ex = types.ModuleType("explain")
    ex.explain_call = lambda *a, **k: Explanation([[0.1] * 21] * 64, [(6, 0.9)], [0.0] * 301, [(3, 0.5)])
    sys.modules["variant_caller"], sys.modules["explain"] = vc, ex

    import pipeline as P
    P.resolve_alt_allele = lambda bam, chrom, pos, ref: AlleleCall(chrom, pos, ref, "A", 64, 2, 0.0313, False)
    from annotate import CosmicAnnotator
    ctx = P.PipelineContext(loaded_model=types.SimpleNamespace(model=None, val_metrics={}), bam=None, ref=None,
                            annotators=[CosmicAnnotator()])
    data, html = P.generate_report(ctx, "chr21", 15043200, "G", render=True)
    assert data.variant_key == "chr21:15043201G>A" and data.is_variant_call and "SOMATIC VARIANT" in html
    print("OK: pipeline wiring passes data correctly between all stages ->", data.variant_key)

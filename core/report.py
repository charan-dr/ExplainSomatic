"""
report.py
----------
This is the actual handoff point to the backend. Everything upstream
(variant_caller, allele_resolver, explain, annotate) produces Python
dataclasses full of tensors and floats; a backend endpoint should never have
to know about any of that. build_report_data() collapses all of it into one
flat, JSON-serializable ReportData object -- that object IS the API
contract. A FastAPI endpoint can do:

    data = pipeline.generate_report(...)
    return data.to_dict()            # JSON response, done

render_html() is a separate, optional second step that turns the same
ReportData into the actual two-page plain-language document a clinician
reads. Kept separate from build_report_data() on purpose: the backend may
want the JSON for its own UI and never call render_html() at all, or a
batch script may want the HTML without ever standing up a server. Neither
caller should be forced to pay for the other's output format.

PDF export is intentionally NOT implemented here yet -- render_html()'s
output is plain, self-contained HTML (inline CSS, inline base64 PNG for the
Grad-CAM heatmap, no external assets), which is the easiest possible input
for a PDF step later (weasyprint or a headless-Chrome print-to-PDF both take
HTML directly) without this module needing to pick that dependency now.
"""

import base64
import io
from dataclasses import dataclass, asdict
from datetime import datetime, timezone

import matplotlib
matplotlib.use("Agg")  # headless -- this module may run inside a backend process with no display
import matplotlib.pyplot as plt
import numpy as np


@dataclass
class ReportData:
    variant_key: str              # e.g. "chr21:15043201G>A"
    chrom: str
    pos_1based: int
    ref: str
    alt: str
    depth: int
    alt_count: int
    vaf: float
    is_low_vaf: bool              # vaf < 0.05, the Objective 2 threshold
    probability: float
    is_variant_call: bool
    decision_threshold: float
    model_val_metrics: dict        # calibrated_val_metrics from the checkpoint, for a methods footnote
    top_reads: list
    top_context_offsets: list
    is_multiallelic: bool
    annotation_sources: list       # list of dicts (SourceResult.to_dict()-shaped)
    any_clinically_flagged: bool
    generated_at_utc: str

    def to_dict(self):
        return asdict(self)


def build_report_data(allele_call, variant_call, explanation, annotation, val_metrics):
    """allele_call: allele_resolver.AlleleCall
       variant_call: variant_caller.VariantCall
       explanation:  explain.Explanation
       annotation:   annotate.AnnotationResult
       val_metrics:  dict, e.g. loaded.val_metrics from variant_caller.load_model()
    """
    return ReportData(
        variant_key=allele_call.variant_key(),
        chrom=allele_call.chrom,
        pos_1based=allele_call.pos + 1,
        ref=allele_call.ref,
        alt=allele_call.alt,
        depth=allele_call.depth,
        alt_count=allele_call.alt_count,
        vaf=allele_call.alt_fraction,
        is_low_vaf=allele_call.alt_fraction < 0.05,
        probability=round(variant_call.probability, 4),
        is_variant_call=variant_call.is_variant,
        decision_threshold=round(variant_call.threshold_used, 4),
        model_val_metrics=val_metrics or {},
        top_reads=explanation.top_reads,
        top_context_offsets=explanation.top_context_offsets,
        is_multiallelic=allele_call.is_multiallelic,
        annotation_sources=[s.to_dict() if hasattr(s, "to_dict") else s for s in annotation.sources],
        any_clinically_flagged=annotation.any_clinically_flagged(),
        generated_at_utc=datetime.now(timezone.utc).isoformat(timespec="seconds"),
    )


def _heatmap_png_base64(pileup_heatmap, dpi=110):
    """pileup_heatmap: (64, 21) nested list, as stored on ReportData... but
    ReportData deliberately doesn't carry the full heatmap (JSON payload
    bloat for a 64x21 grid on every variant). render_html() is called with
    the Explanation object directly for this reason -- see render_html()'s
    signature below."""
    arr = np.array(pileup_heatmap, dtype=np.float32)
    fig, ax = plt.subplots(figsize=(4.2, 6.0))
    ax.imshow(arr, aspect="auto", cmap="inferno", vmin=0, vmax=1)
    ax.set_xlabel("position in pileup window")
    ax.set_ylabel("read index")
    ax.set_title("Grad-CAM: evidence driving this call")
    fig.tight_layout()
    buf = io.BytesIO()
    fig.savefig(buf, format="png", dpi=dpi)
    plt.close(fig)
    return base64.b64encode(buf.getvalue()).decode("ascii")


_HTML_TEMPLATE = """<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>ExplainSomatic Report — {variant_key}</title>
<style>
  body {{ font-family: Georgia, 'Times New Roman', serif; max-width: 760px; margin: 2em auto;
         color: #222; line-height: 1.5; }}
  h1 {{ font-size: 1.4em; border-bottom: 2px solid #5c4033; padding-bottom: 0.2em; }}
  h2 {{ font-size: 1.05em; color: #5c4033; margin-top: 1.6em; }}
  .verdict {{ font-size: 1.2em; font-weight: bold; padding: 0.6em 1em; border-radius: 6px; }}
  .verdict.called {{ background: #fde3e3; color: #7a1f1f; }}
  .verdict.not_called {{ background: #e6f3e6; color: #1f5c1f; }}
  .flagged {{ background: #fff3cd; color: #7a5b00; padding: 0.5em 1em; border-radius: 6px; margin-top: 0.6em; }}
  table {{ border-collapse: collapse; width: 100%; margin: 0.6em 0; }}
  td, th {{ border: 1px solid #ccc; padding: 0.35em 0.6em; text-align: left; font-size: 0.95em; }}
  .source-hit {{ color: #7a1f1f; font-weight: bold; }}
  .source-miss {{ color: #666; }}
  .fig {{ text-align: center; margin: 1em 0; }}
  .fig img {{ max-width: 100%; border: 1px solid #ddd; }}
  .footnote {{ font-size: 0.8em; color: #666; margin-top: 2em; border-top: 1px solid #ccc; padding-top: 0.6em; }}
</style>
</head>
<body>

<h1>ExplainSomatic Variant Report</h1>
<p><strong>Position:</strong> {variant_key} &nbsp;|&nbsp; <strong>Generated:</strong> {generated_at_utc}</p>

<div class="verdict {verdict_class}">{verdict_text}</div>
{flagged_banner}

<h2>What the model saw</h2>
<table>
  <tr><th>Observed variant allele frequency (VAF)</th><td>{vaf_pct} {low_vaf_note}</td></tr>
  <tr><th>Supporting reads / total depth</th><td>{alt_count} / {depth}</td></tr>
  <tr><th>Model confidence (probability of somatic mutation)</th><td>{prob_pct}</td></tr>
  <tr><th>Decision threshold used</th><td>{threshold_pct} (calibrated on held-out data, not a default 0.5 cutoff)</td></tr>
  {multiallelic_row}
</table>

<h2>Why the model made this call</h2>
<p>The heatmap below highlights which sequencing reads and which positions in the local window
most influenced the model's decision (Grad-CAM over the pileup encoder). Brighter cells mattered more.</p>
<div class="fig"><img src="data:image/png;base64,{heatmap_b64}" alt="Grad-CAM heatmap"></div>
<p><strong>Most influential reads</strong> (by read index): {top_reads_text}</p>
<p><strong>Most relevant surrounding sequence positions</strong> (offset from this site, in base pairs):
{top_context_text}</p>

<h2>Clinical annotation</h2>
<table>
  <tr><th>Source</th><th>Result</th></tr>
  {annotation_rows}
</table>

<div class="footnote">
  Model validation reference: {val_metrics_text}<br>
  This report is generated output from an investigational research tool and is not a substitute
  for clinical judgement or standard-of-care diagnostic testing.
</div>

</body>
</html>
"""


def render_html(report_data, explanation):
    """report_data: ReportData (from build_report_data()).
    explanation:    explain.Explanation -- passed separately so the full
                     64x21 heatmap (not carried on ReportData, see
                     _heatmap_png_base64's docstring above) is available for
                     rendering."""
    verdict_class = "called" if report_data.is_variant_call else "not_called"
    verdict_text = (f"Called as a SOMATIC VARIANT ({report_data.variant_key})"
                     if report_data.is_variant_call else
                     f"NOT called as a somatic variant ({report_data.variant_key})")

    flagged_banner = ""
    if report_data.any_clinically_flagged:
        flagged_banner = '<div class="flagged">This position has a prior entry in at least one ' \
                          'clinical annotation source -- see the Clinical annotation section below.</div>'

    low_vaf_note = "(below the 5% low-VAF threshold -- the regime associated with emerging drug resistance)" \
        if report_data.is_low_vaf else ""

    multiallelic_row = ""
    if report_data.is_multiallelic:
        multiallelic_row = ('<tr><th>Note</th><td>A second alternate allele was also observed at this '
                             'position above background level -- treat as potentially multiallelic.</td></tr>')

    top_reads_text = ", ".join(f"#{i} (score {s:.2f})" for i, s in report_data.top_reads) or "none"
    top_context_text = ", ".join(f"{('+' if o >= 0 else '')}{o}bp (score {s:.2f})"
                                  for o, s in report_data.top_context_offsets) or "none"

    annotation_rows = ""
    for s in report_data.annotation_sources:
        css = "source-hit" if s.get("found") else "source-miss"
        summary = s.get("summary") or ("Error: " + s.get("error", "unknown")) if s.get("error") else s.get("summary", "")
        annotation_rows += f'<tr><td>{s.get("source","?")}</td><td class="{css}">{summary}</td></tr>\n  '

    val_metrics = report_data.model_val_metrics or {}
    overall = val_metrics.get("overall", {})
    val_metrics_text = (f"F1={overall.get('f1', 'n/a')}, precision={overall.get('precision', 'n/a')}, "
                         f"recall={overall.get('recall', 'n/a')} on held-out validation data at the "
                         f"calibrated threshold.") if overall else "not available for this checkpoint."

    heatmap_b64 = _heatmap_png_base64(explanation.pileup_heatmap)

    return _HTML_TEMPLATE.format(
        variant_key=report_data.variant_key,
        generated_at_utc=report_data.generated_at_utc,
        verdict_class=verdict_class,
        verdict_text=verdict_text,
        flagged_banner=flagged_banner,
        vaf_pct=f"{report_data.vaf * 100:.2f}%",
        low_vaf_note=low_vaf_note,
        alt_count=report_data.alt_count,
        depth=report_data.depth,
        prob_pct=f"{report_data.probability * 100:.1f}%",
        threshold_pct=f"{report_data.decision_threshold * 100:.1f}%",
        multiallelic_row=multiallelic_row,
        heatmap_b64=heatmap_b64,
        top_reads_text=top_reads_text,
        top_context_text=top_context_text,
        annotation_rows=annotation_rows,
        val_metrics_text=val_metrics_text,
    )


if __name__ == "__main__":
    # Full smoke test using hand-built stand-ins for every upstream
    # dataclass -- exercises build_report_data() and render_html() without
    # needing torch/pysam/a real model at all.
    from allele_resolver import AlleleCall
    from variant_caller import VariantCall
    from explain import Explanation
    from annotate import AnnotationResult, SourceResult

    allele_call = AlleleCall(chrom="chr21", pos=15043200, ref="G", alt="A",
                              depth=64, alt_count=2, alt_fraction=0.0313, is_multiallelic=False)
    variant_call = VariantCall(probability=0.91, is_variant=True, threshold_used=0.42, logit=2.3)
    explanation = Explanation(
        pileup_heatmap=[[0.0] * 21 for _ in range(64)],
        top_reads=[(6, 0.95), (40, 0.40)],
        context_attention=[0.0] * 301,
        top_context_offsets=[(20, 0.88), (-5, 0.61)],
    )
    annotation = AnnotationResult(
        chrom="chr21", pos=15043201, ref="G", alt="A",
        sources=[SourceResult(source="ClinVar", found=False, summary="Not found in ClinVar."),
                 SourceResult(source="COSMIC", found=False, error="no_api_token",
                              summary="COSMIC not configured (requires a licensed API token).")],
    )

    data = build_report_data(allele_call, variant_call, explanation, annotation,
                              val_metrics={"overall": {"f1": 0.34, "precision": 0.21, "recall": 0.88}})
    print("ReportData.to_dict():")
    import json
    print(json.dumps(data.to_dict(), indent=2))

    html = render_html(data, explanation)
    out_path = "/tmp/explainsomatic_report_smoketest.html"
    with open(out_path, "w") as f:
        f.write(html)
    print(f"\nOK: wrote {len(html)} chars of HTML to {out_path}")
    assert "chr21:15043201G>A" in html
    assert "Called as a SOMATIC VARIANT" in html
    print("OK: report assembles and renders correctly end to end")

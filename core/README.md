# ExplainSomatic

Deep-learning somatic mutation detection with an explainable, annotated
clinical report. See `OBJECTIVE3_ARCHITECTURE.md` for the design rationale,
current project status across all three objectives, and known gaps. This
file is just "how do I run it."

## 1. File structure

Everything lives flat in one directory on purpose -- every module does a
plain `from models import ...` / `from real_data import ...` style import,
not a package-relative one, so **all files below must stay in the same
directory**. Do not move the new Objective 3 files into a subfolder.

```
ExplainSomatic-main/
│
├── requirements.txt              NEW -- install this first
├── README.md                     NEW -- this file
├── OBJECTIVE3_ARCHITECTURE.md    NEW -- design doc + project status + roadmap
│
├── candidate_generation.py       Objective 1/2 -- finds candidate sites from a BAM
├── real_data.py                  Objective 1/2 -- builds pileup/context tensors, caches to .h5
├── repair_vaf.py                 Objective 1/2 -- utility: patches VAF into an existing cache
├── models.py                     Objective 1 -- ExplainSomaticModel (CNN + Transformer fusion)
├── losses.py                     Objective 2 -- VAF-aware loss
├── train_production.py           Objective 1/2 -- training loop, calibration, saves checkpoints
├── gradcam.py                    Objective 3 (pre-existing) -- Grad-CAM over the CNN stream
│
├── allele_resolver.py            Objective 3 NEW -- resolves the actual ALT base from a BAM
├── variant_caller.py             Objective 3 NEW -- loads a checkpoint, runs calibrated inference
├── explain.py                    Objective 3 NEW -- Grad-CAM + cross-attention -> Explanation
├── annotate.py                   Objective 3 NEW -- ClinVar (live) / COSMIC / OncoKB (stubs)
├── report.py                     Objective 3 NEW -- ReportData (JSON) + HTML rendering
├── pipeline.py                   Objective 3 NEW -- the single function the backend calls
│
├── ExplainSomatic_Colab.ipynb    Training / experimentation notebook
├── TECHNICAL_REFERENCE.pdf       Full technical write-up of Objectives 1-2
└── SESSION_REPORT.pdf            Development history / session notes
```

Data and model artifacts are **not** part of this repo -- you supply them
at the paths you choose:

```
your-data-folder/
├── checkpoints/
│   └── best.pt            <- produced by train_production.py
├── sample.bam              <- indexed (sample.bam.bai next to it)
├── reference.fa             <- indexed (reference.fa.fai next to it)
└── candidates.bed           <- produced by candidate_generation.py
```

## 2. Install

```bash
pip install -r requirements.txt
```

On Colab, `torch` is already present; you mainly need `pip install pysam
h5py requests`.

## 3. Sanity-check Objective 3 on its own (no BAM, no checkpoint needed)

Every new module has a self-contained smoke test in its `__main__` block.
Run these first -- if they pass, the logic is correct and any later failure
is in your data/paths, not the code:

```bash
python3 allele_resolver.py   # pure Python, no dependencies beyond the stdlib
python3 annotate.py          # needs `requests`; tests the stub path, no network needed
python3 report.py            # needs numpy + matplotlib; writes a sample HTML report to /tmp
python3 pipeline.py          # stubs out torch/pysam; checks the stages wire together correctly
python3 variant_caller.py    # pure Python threshold-decision check
python3 explain.py           # needs torch; checks the Grad-CAM/attention summarizer logic
```

`report.py`'s test writes `/tmp/explainsomatic_report_smoketest.html` --
open it in a browser to see what a rendered report looks like end to end.

## 4. Run on a real site (needs a trained checkpoint + indexed BAM/FASTA)

```python
from pipeline import load_context, generate_report, close_context

ctx = load_context(
    ckpt_path="your-data-folder/checkpoints/best.pt",
    bam_path="your-data-folder/sample.bam",
    ref_path="your-data-folder/reference.fa",
)

data, html = generate_report(ctx, chrom="chr21", pos=15043200, ref_base="G", render=True)

print(data.to_dict())          # this is the JSON a backend endpoint would return
with open("report.html", "w") as f:
    f.write(html)               # this is the clinician-facing document

close_context(ctx)
```

`pos` is 0-based, matching `candidate_generation.py`'s output convention.

## 5. Run on a whole sample (candidates file -> one report per called variant)

```python
from pipeline import load_context, generate_batch_report, close_context

ctx = load_context(
    "your-data-folder/checkpoints/best.pt",
    "your-data-folder/sample.bam",
    "your-data-folder/reference.fa",
)
reports = generate_batch_report(ctx, "your-data-folder/candidates.bed", out_dir="reports/")
close_context(ctx)
```

Only sites the model actually calls positive go through the explain/annotate
stages and get an HTML file written to `reports/`; everything else is
skipped to avoid wasting ClinVar/COSMIC lookups on negatives.

## 6. Adding COSMIC / OncoKB once you have API tokens

```python
from annotate import ClinVarAnnotator, CosmicAnnotator, OncoKBAnnotator
from pipeline import load_context

annotators = [
    ClinVarAnnotator(),
    CosmicAnnotator(api_token="YOUR_COSMIC_TOKEN"),
    OncoKBAnnotator(api_token="YOUR_ONCOKB_TOKEN"),
]
ctx = load_context(ckpt_path=..., bam_path=..., ref_path=..., annotators=annotators)
```

Until then, `CosmicAnnotator()` / `OncoKBAnnotator()` with no token return a
clearly-labelled "not configured" result rather than failing.

## 7. Before trusting ClinVar results

`annotate.py`'s `ClinVarAnnotator` currently queries NCBI using the
**GRCh37** coordinate field (`chrpos37`). This project is on **GRCh38**.
Fix the field name in `annotate.py` and validate against a known variant
before relying on any ClinVar hit/miss. This is flagged in
`OBJECTIVE3_ARCHITECTURE.md` (Section 5, item 4) and is the single most
important thing to fix before this goes near real annotation.

## 8. What's not done yet

See `OBJECTIVE3_ARCHITECTURE.md` Sections 1, 6 and 7 for the full list
(Objective 2's gnomAD filter, low-VAF evaluation data, COSMIC/OncoKB keys,
PDF export, the usability study, and the backend itself).

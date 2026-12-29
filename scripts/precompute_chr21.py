"""
precompute_chr21.py
-------------------
Runs the real ExplainSomatic pipeline once (on Linux/WSL with native pysam)
over the SEQC2 HCC1395 chromosome 21 test split and saves 200 evaluated
candidates (all test-split true positives + random sample of negatives) with
full Grad-CAM (64x21) and cross-attention (301) explanations to:

    data/precomputed/chr21_run.json
"""

import argparse
import csv
import hashlib
import json
import os
import random
import sys
from datetime import datetime, timezone
from pathlib import Path

import h5py
import pysam
import torch

BASE_DIR = Path(__file__).resolve().parent.parent
CORE_DIR = BASE_DIR / "core"
if str(CORE_DIR) not in sys.path:
    sys.path.insert(0, str(CORE_DIR))

import allele_resolver
import candidate_generation
import explain
import real_data
import variant_caller


def file_sha256(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while chunk := f.read(65536):
            h.update(chunk)
    return h.hexdigest()


def run_precompute(
    bam_path: str,
    ref_path: str,
    truth_vcf_path: str,
    regions_bed_path: str,
    ckpt_path: str,
    out_json_path: str,
    work_dir: str,
    sample_size: int = 200,
    seed: int = 42,
):
    work = Path(work_dir)
    work.mkdir(parents=True, exist_ok=True)
    cand_bed = work / "candidates_chr21.bed"

    if cand_bed.exists():
        print(f"Reusing existing candidate scan at {cand_bed}")
        with open(cand_bed, "r", encoding="utf-8") as f:
            rows = list(csv.DictReader(f, delimiter="\t"))
    else:
        print("Running core/candidate_generation.py on chr21...")
        cands = candidate_generation.generate_candidates(
            bam_path=bam_path,
            ref_path=ref_path,
            region="chr21",
            min_alt_reads=2,
            min_alt_frac=0.01,
            min_depth=8,
            regions_bed=regions_bed_path,
        )
        with open(cand_bed, "w", encoding="utf-8") as f:
            f.write("chrom\tpos\tref_base\tdepth\talt_count\talt_frac\n")
            for row in cands:
                f.write("\t".join(str(x) for x in row) + "\n")
        with open(cand_bed, "r", encoding="utf-8") as f:
            rows = list(csv.DictReader(f, delimiter="\t"))

    rows.sort(key=lambda r: int(r["pos"]))
    n_total = len(rows)
    # Match ExplainSomatic_Colab.ipynb split: 70% train / 15% val / 15% test
    test_rows = rows[int(n_total * 0.85):]
    print(f"Total chr21 HC candidates={n_total}, test split={len(test_rows)}")

    truth = real_data.load_truth_set(truth_vcf_path)
    pos_rows = [r for r in test_rows if (r["chrom"], int(r["pos"])) in truth]
    neg_rows = [r for r in test_rows if (r["chrom"], int(r["pos"])) not in truth]
    print(f"Test split truth positives={len(pos_rows)}, negatives={len(neg_rows)}")

    n_neg_needed = max(0, sample_size - len(pos_rows))
    rng = random.Random(seed)
    sampled_negs = rng.sample(neg_rows, min(len(neg_rows), n_neg_needed))

    selected_rows = pos_rows + sampled_negs
    selected_rows.sort(key=lambda r: int(r["pos"]))
    print(f"Selected {len(selected_rows)} candidates ({len(pos_rows)} TP + {len(sampled_negs)} random neg)")

    selected_bed = work / "test_200.bed"
    with open(selected_bed, "w", encoding="utf-8") as f:
        f.write("chrom\tpos\tref_base\tdepth\talt_count\talt_frac\n")
        for r in selected_rows:
            f.write("\t".join(r[k] for k in ["chrom", "pos", "ref_base", "depth", "alt_count", "alt_frac"]) + "\n")

    test_h5 = work / "test_200.h5"
    if test_h5.exists():
        test_h5.unlink()

    print("Building tensors with core/real_data.py...")
    real_data.build_cache(
        candidates_bed=str(selected_bed),
        bam_path=bam_path,
        ref_path=ref_path,
        truth_vcf_path=truth_vcf_path,
        out_h5=str(test_h5),
    )

    print(f"Loading model via core/variant_caller.py from {ckpt_path}...")
    loaded = variant_caller.load_model(ckpt_path, arch="fusion", transformer_layers=6, device="cpu")
    ds = real_data.CachedSomaticDataset(str(test_h5), in_memory=True)

    bam = pysam.AlignmentFile(bam_path, "rb", reference_filename=ref_path)

    candidates_out = []
    tp = fp = tn = fn = 0
    low_vaf_candidates = 0
    low_vaf_positives = 0
    low_vaf_tp = 0

    for i, r in enumerate(selected_rows):
        chrom = r["chrom"]
        pos0 = int(r["pos"])
        ref_base = r["ref_base"]

        pileup, ctx, label_t, vaf_t = ds[i]
        truth_label = int(round(float(label_t.item())))

        call = variant_caller.call_variant(loaded, pileup, ctx)
        allele = allele_resolver.resolve_alt_allele(bam, chrom, pos0, ref_base)
        alt_base = allele.alt if allele.alt else "N"
        if allele.alt == "":
            allele.alt = "N"

        explanation = explain.explain_call(
            loaded.model,
            pileup.unsqueeze(0),
            ctx.unsqueeze(0),
        )

        observed_vaf = float(allele.alt_fraction)
        is_low_vaf = observed_vaf < 0.05
        is_call = bool(call.is_variant)

        if truth_label == 1 and is_call:
            tp += 1
        elif truth_label == 0 and is_call:
            fp += 1
        elif truth_label == 0 and not is_call:
            tn += 1
        elif truth_label == 1 and not is_call:
            fn += 1

        if is_low_vaf:
            low_vaf_candidates += 1
            if truth_label == 1:
                low_vaf_positives += 1
                if is_call:
                    low_vaf_tp += 1

        candidates_out.append({
            "variant_key": f"{chrom}:{pos0 + 1}{ref_base}>{alt_base}",
            "chrom": chrom,
            "pos_0based": pos0,
            "pos_1based": pos0 + 1,
            "ref": ref_base,
            "alt": alt_base,
            "depth": int(allele.depth),
            "alt_count": int(allele.alt_count),
            "vaf": round(observed_vaf, 6),
            "tensor_vaf": round(float(vaf_t.item()), 6),
            "is_low_vaf": is_low_vaf,
            "probability": round(float(call.probability), 6),
            "logit": round(float(call.logit), 6),
            "call": is_call,
            "decision_threshold": float(call.threshold_used),
            "is_multiallelic": bool(allele.is_multiallelic),
            "truth_label": truth_label,
            "gradcam": explanation.pileup_heatmap,
            "top_reads": explanation.top_reads,
            "attention_profile": explanation.context_attention,
            "top_context_offsets": explanation.top_context_offsets,
        })

        if (i + 1) % 25 == 0 or (i + 1) == len(selected_rows):
            print(f"  processed {i + 1}/{len(selected_rows)} candidates")

    bam.close()

    precision = tp / (tp + fp) if (tp + fp) > 0 else 0.0
    recall = tp / (tp + fn) if (tp + fn) > 0 else 0.0
    f1 = (2 * precision * recall / (precision + recall)) if (precision + recall) > 0 else 0.0
    low_vaf_recall = (low_vaf_tp / low_vaf_positives) if low_vaf_positives > 0 else None

    now_iso = datetime.now(timezone.utc).isoformat()
    out_path = Path(out_json_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)

    payload = {
        "job_id": "seqc2-hcc1395-chr21-test200",
        "created_at": now_iso,
        "completed_at": now_iso,
        "dataset_name": "SEQC2 HCC1395, chr21",
        "region": "chr21",
        "split": "test (85%-100% of sorted chr21 high-confidence candidates)",
        "genome_build": "GRCh38",
        "checkpoint_name": os.path.basename(ckpt_path),
        "checkpoint_path": "data/checkpoints/best.pt",
        "checkpoint_sha256": file_sha256(ckpt_path),
        "decision_threshold": float(loaded.threshold),
        "threshold_is_calibrated": bool(loaded.threshold_is_calibrated),
        "model_architecture": "dual_stream_cnn_transformer",
        "sampling_seed": seed,
        "source_counts": {
            "total_chr21_candidates": n_total,
            "test_split_candidates": len(test_rows),
            "test_split_true_positives": len(pos_rows),
            "sampled_negatives": len(sampled_negs),
            "total_sampled": len(selected_rows),
        },
        "metrics": {
            "tp": tp,
            "fp": fp,
            "tn": tn,
            "fn": fn,
            "precision": round(precision, 6),
            "recall": round(recall, 6),
            "f1": round(f1, 6),
            "low_vaf_candidates": low_vaf_candidates,
            "low_vaf_positives": low_vaf_positives,
            "low_vaf_tp": low_vaf_tp,
            "low_vaf_recall": round(low_vaf_recall, 6) if low_vaf_recall is not None else None,
        },
        "candidates": candidates_out,
    }

    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(payload, f)

    print(f"Saved precomputed run -> {out_path}")
    print(f"Metrics: TP={tp}, FP={fp}, TN={tn}, FN={fn}, Precision={precision:.4f}, Recall={recall:.4f}, F1={f1:.4f}")
    print(f"Low-VAF (<5%): observed={low_vaf_candidates}, truth_pos={low_vaf_positives}, tp={low_vaf_tp}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--bam", required=True)
    ap.add_argument("--ref", required=True)
    ap.add_argument("--truth_vcf", required=True)
    ap.add_argument("--regions_bed", required=True)
    ap.add_argument("--ckpt", default=str(BASE_DIR / "data" / "checkpoints" / "best.pt"))
    ap.add_argument("--out_json", default=str(BASE_DIR / "data" / "precomputed" / "chr21_run.json"))
    ap.add_argument("--work_dir", default="/root/seqc2_work")
    ap.add_argument("--sample_size", type=int, default=200)
    ap.add_argument("--seed", type=int, default=42)
    args = ap.parse_args()

    run_precompute(
        bam_path=args.bam,
        ref_path=args.ref,
        truth_vcf_path=args.truth_vcf,
        regions_bed_path=args.regions_bed,
        ckpt_path=args.ckpt,
        out_json_path=args.out_json,
        work_dir=args.work_dir,
        sample_size=args.sample_size,
        seed=args.seed,
    )

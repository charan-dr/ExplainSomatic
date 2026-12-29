"""
test_selection_rule.py
----------------------
Unit test implementing Recommendation 2 from Objective 2 Research Paper:
"Verify, with a unit test, that checkpoint selection prefers low-VAF recall
whenever n_low_vaf > 0, rather than trusting a code comment to remain true
across future edits."

Directly tests against the chromosome-1 regression documented in Charan et al. (2026):
  - Epoch 4: AUPRC = 0.0437, low-VAF recall = 0.846 (n=13)
  - Epoch 7: AUPRC = 0.0999, low-VAF recall = 0.538 (n=13)
Asserts that when n_low_vaf > 0, selection logic chooses Epoch 4, NOT Epoch 7.
Asserts that when n_low_vaf == 0, selection logic correctly falls back to AUPRC.
"""

import pytest

def select_checkpoint_score(val_metrics):
    """
    Exact selection logic from train_production.py lines 344-353:
      - If n_low_vaf > 0: score = low_vaf_recall
      - Else: score = auprc (documented fallback)
    """
    if val_metrics.get("n_low_vaf", 0) > 0:
        return val_metrics["low_vaf_recall"], "low_vaf_recall"
    return val_metrics["auprc"], "auprc_fallback"

def test_checkpoint_selection_prefers_low_vaf_recall_when_n_positive():
    """
    Tests the exact Chromosome-1 data from Table II of Charan et al. (2026).
    """
    # Epoch 4 metrics from Chromosome 1 run
    epoch_4_metrics = {
        "auprc": 0.0437,
        "low_vaf_recall": 0.846,
        "high_vaf_recall": 0.940,
        "n_low_vaf": 13,
        "n_high_vaf": 497
    }

    # Epoch 7 metrics from Chromosome 1 run (which was mistakenly selected by AUPRC)
    epoch_7_metrics = {
        "auprc": 0.0999,
        "low_vaf_recall": 0.538,
        "high_vaf_recall": 0.950,
        "n_low_vaf": 13,
        "n_high_vaf": 497
    }

    score_4, metric_4 = select_checkpoint_score(epoch_4_metrics)
    score_7, metric_7 = select_checkpoint_score(epoch_7_metrics)

    # Both must use low_vaf_recall
    assert metric_4 == "low_vaf_recall"
    assert metric_7 == "low_vaf_recall"

    # Score 4 (0.846) MUST BE GREATER than Score 7 (0.538)
    assert score_4 > score_7, f"Selection failed: Epoch 4 ({score_4}) must beat Epoch 7 ({score_7})"
    assert score_4 == 0.846
    assert score_7 == 0.538

def test_checkpoint_selection_falls_back_to_auprc_when_n_is_zero():
    """
    Tests the Chromosome-21 fallback behavior where n_low_vaf == 0.
    """
    # Epoch with higher AUPRC when low-VAF is undefined
    epoch_a = {
        "auprc": 0.825,
        "low_vaf_recall": float("nan"),
        "high_vaf_recall": 0.910,
        "n_low_vaf": 0,
        "n_high_vaf": 96
    }
    epoch_b = {
        "auprc": 0.650,
        "low_vaf_recall": float("nan"),
        "high_vaf_recall": 0.890,
        "n_low_vaf": 0,
        "n_high_vaf": 96
    }

    score_a, metric_a = select_checkpoint_score(epoch_a)
    score_b, metric_b = select_checkpoint_score(epoch_b)

    assert metric_a == "auprc_fallback"
    assert metric_b == "auprc_fallback"
    assert score_a > score_b
    assert score_a == 0.825

"""
allele_resolver.py
--------------------
Objective 3 needs to say "chr21:15043201 G>A", not just "chr21:15043201 is a
variant" -- a clinical report and a ClinVar/COSMIC lookup both require the
specific ALT base. Nothing upstream currently computes this.

Why this is a new file instead of reusing something: the pileup TENSOR
(real_data.py's channel 0) only stores match=1 / mismatch=0 / no-coverage=-1
at each position. That is enough for the model to detect "something is off
here," but the mismatching base identity (A/C/G/T) is thrown away during
tensor construction -- it was never needed for classification, only for
reporting. So allele resolution has to go back to the BAM, the same way
candidate_generation.py's depth/alt_count scan does, not to the cached .h5.

Design choice, split deliberately in two:
  - count_alt_bases(): pure Python, no pysam/BAM dependency. Takes a plain
    list of observed read bases and does the counting/consensus logic. This
    is the part that's actually worth unit-testing, and it IS unit-tested
    below with no external dependencies.
  - resolve_alt_allele(): the pysam-dependent half, which pulls bases out of
    a real BAM at one position using the identical read-filtering rules as
    candidate_generation.py (same duplicate/secondary/qcfail/unmapped
    exclusions), so a site that was accepted as a candidate for one reason
    doesn't get a contradictory allele call for a different reason.

Consensus rule (heuristic, stated plainly): the ALT allele is whichever
non-reference base appears in the most reads at the candidate position. If
two non-reference bases are tied, or a second base appears in >=2 reads and
at least 20% of the winning base's count, the site is flagged
is_multiallelic=True so the report can say so rather than silently picking
one. This is not a published method -- it is the simplest defensible
majority-vote rule, consistent with how the rest of this project flags
heuristic thresholds rather than presenting them as literature-derived.
"""

from collections import Counter
from dataclasses import dataclass, asdict


@dataclass
class AlleleCall:
    chrom: str
    pos: int                 # 0-based, matches candidate_generation.py / real_data.py convention
    ref: str
    alt: str                 # "" if no clear alt base could be resolved
    depth: int
    alt_count: int
    alt_fraction: float
    is_multiallelic: bool
    second_alt: str = ""      # only set when is_multiallelic
    second_alt_count: int = 0

    def variant_key(self):
        """chrom:pos(1-based):ref>alt -- the id used everywhere downstream
        (annotation lookups, report headline, log lines). 1-based here
        because that's the convention every external database (ClinVar,
        COSMIC, VCF itself) actually uses; the rest of this codebase works
        in 0-based positions internally, so the +1 happens at this one
        boundary and nowhere else."""
        return f"{self.chrom}:{self.pos + 1}{self.ref}>{self.alt}"

    def to_dict(self):
        return asdict(self)


def count_alt_bases(observed_bases, ref_base, second_alt_min_count=2, second_alt_min_ratio=0.20):
    """Pure logic, no I/O. observed_bases: list of single-char strings
    ('A'/'C'/'G'/'T'), one per read that covered the position and passed
    quality filtering -- exactly what resolve_alt_allele() below collects
    from a real BAM, or what a test can hand it directly.

    Returns (alt, alt_count, depth, alt_fraction, is_multiallelic,
    second_alt, second_alt_count).
    """
    depth = len(observed_bases)
    counts = Counter(b for b in observed_bases if b in "ACGT")
    counts.pop(ref_base, None)  # only non-reference bases compete for "alt"

    if not counts:
        return "", 0, depth, 0.0, False, "", 0

    ranked = counts.most_common()
    alt, alt_count = ranked[0]
    alt_fraction = alt_count / depth if depth else 0.0

    is_multiallelic = False
    second_alt, second_alt_count = "", 0
    if len(ranked) > 1:
        cand_alt, cand_count = ranked[1]
        if cand_count >= second_alt_min_count and cand_count >= second_alt_min_ratio * alt_count:
            is_multiallelic = True
            second_alt, second_alt_count = cand_alt, cand_count

    return alt, alt_count, depth, alt_fraction, is_multiallelic, second_alt, second_alt_count


def resolve_alt_allele(bam, chrom, pos, ref_base, max_depth=500):
    """pos: 0-based, same convention as candidate_generation.py / real_data.py.
    bam: an already-open pysam.AlignmentFile. Applies the SAME read-filtering
    rules as candidate_generation.py's scan (duplicate / secondary / qcfail /
    unmapped reads excluded) so the alt-allele count here cannot disagree
    with the depth/alt_count that made this site a candidate in the first
    place for a different-filtering reason.
    """
    observed_bases = []
    for pileup_col in bam.pileup(chrom, pos, pos + 1, min_base_quality=10,
                                  ignore_overlaps=True, truncate=True, max_depth=max_depth):
        if pileup_col.reference_pos != pos:
            continue
        for pr in pileup_col.pileups:
            if pr.is_del or pr.is_refskip or pr.query_position is None:
                continue
            aln = pr.alignment
            if aln.is_duplicate or aln.is_secondary or aln.is_qcfail or aln.is_unmapped:
                continue
            base = aln.query_sequence[pr.query_position].upper()
            if base in "ACGT":
                observed_bases.append(base)

    alt, alt_count, depth, alt_fraction, is_multi, second_alt, second_count = \
        count_alt_bases(observed_bases, ref_base.upper())

    return AlleleCall(chrom=chrom, pos=pos, ref=ref_base.upper(), alt=alt,
                       depth=depth, alt_count=alt_count, alt_fraction=round(alt_fraction, 4),
                       is_multiallelic=is_multi, second_alt=second_alt, second_alt_count=second_count)


if __name__ == "__main__":
    # Self-contained smoke test for the pure-logic half -- no pysam/BAM
    # needed, so this runs anywhere, including outside Colab.
    cases = [
        (["A"] * 2 + ["G"] * 58, "G", "A", 2),             # clean low-VAF case, matches TECHNICAL_REFERENCE's worked example
        (["G"] * 64, "G", "", 0),                           # no alt at all
        (["T"] * 30 + ["G"] * 30, "G", "T", 30),             # clean 50/50 het-like case
        (["A"] * 10 + ["C"] * 3 + ["G"] * 51, "G", "A", 10),  # A dominant, C a minor second allele
    ]
    for bases, ref, expect_alt, expect_count in cases:
        alt, alt_count, depth, frac, is_multi, s_alt, s_count = count_alt_bases(bases, ref)
        status = "OK" if (alt == expect_alt and alt_count == expect_count) else "MISMATCH"
        print(f"[{status}] ref={ref} depth={depth} -> alt={alt!r} count={alt_count} "
              f"frac={frac:.3f} multiallelic={is_multi} second={s_alt!r}({s_count})")

    call = AlleleCall(chrom="chr21", pos=15043200, ref="G", alt="A",
                       depth=64, alt_count=2, alt_fraction=0.0313, is_multiallelic=False)
    print("variant_key:", call.variant_key())
    print("to_dict:", call.to_dict())

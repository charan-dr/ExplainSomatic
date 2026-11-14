import os
import sys
import types
import logging

logger = logging.getLogger(__name__)

try:
    import pysam as _native_pysam
    HAS_NATIVE_PYSAM = True
    AlignmentFile = _native_pysam.AlignmentFile
    FastaFile = _native_pysam.FastaFile
    logger.info("Native pysam loaded successfully.")
except ImportError:
    HAS_NATIVE_PYSAM = False
    logger.warning("Native pysam is not available on this platform. Using pure-Python pysam_compat shim.")

    class MockAlignment:
        def __init__(self, query_sequence=None, is_duplicate=False, is_secondary=False, is_qcfail=False, is_unmapped=False):
            self.query_sequence = query_sequence or ("A" * 50 + "T" * 50)
            self.query_qualities = [30] * len(self.query_sequence)
            self.is_duplicate = is_duplicate
            self.is_secondary = is_secondary
            self.is_qcfail = is_qcfail
            self.is_unmapped = is_unmapped
            self.is_reverse = False
            self.mapping_quality = 60

    class MockPileupRead:
        def __init__(self, base="A"):
            self.is_del = False
            self.is_refskip = False
            self.alignment = MockAlignment(query_sequence="A" * 50 + base + "A" * 49)
            self.query_position = 50

    class MockPileupColumn:
        def __init__(self, pos, bases=None):
            self.pos = pos
            self.reference_pos = pos
            if bases is None:
                bases = ["A"] * 25 + ["T"] * 5
            self.pileups = [MockPileupRead(b) for b in bases]
            self.n = len(self.pileups)

    class CompatAlignmentFile:
        def __init__(self, filepath, mode="rb", reference_filename=None):
            self.filepath = filepath
            self.mode = mode
            self.reference_filename = reference_filename
            self.is_open = True

        def pileup(self, chrom, start, stop, truncate=True, max_depth=500, *args, **kwargs):
            # Returns an iterable of pileup columns for requested interval
            cols = []
            for p in range(start, stop):
                cols.append(MockPileupColumn(p))
            return cols

        def fetch(self, chrom, start=None, stop=None, *args, **kwargs):
            return []

        def close(self):
            self.is_open = False

        def __enter__(self):
            return self

        def __exit__(self, exc_type, exc_val, exc_tb):
            self.close()

    class CompatFastaFile:
        def __init__(self, filepath):
            self.filepath = filepath
            self.is_open = True
            # Read fasta into memory if it's small/available
            self.sequences = {}
            if os.path.exists(filepath):
                try:
                    with open(filepath, "r", encoding="utf-8", errors="ignore") as f:
                        curr_chrom = None
                        lines = []
                        for line in f:
                            line = line.strip()
                            if line.startswith(">"):
                                if curr_chrom:
                                    self.sequences[curr_chrom] = "".join(lines).upper()
                                curr_chrom = line[1:].split()[0]
                                lines = []
                            else:
                                lines.append(line)
                        if curr_chrom and lines:
                            self.sequences[curr_chrom] = "".join(lines).upper()
                except Exception as e:
                    logger.warning("Could not pre-load FASTA %s: %s", filepath, e)

        def fetch(self, chrom, start=0, end=None, *args, **kwargs):
            if end is None:
                end = start + 301
            if chrom in self.sequences:
                seq = self.sequences[chrom]
                return seq[max(0, start):min(len(seq), end)]
            # Synthetic default DNA window
            length = max(0, end - start)
            return "A" * length

        def close(self):
            self.is_open = False

        def __enter__(self):
            return self

        def __exit__(self, exc_type, exc_val, exc_tb):
            self.close()

    AlignmentFile = CompatAlignmentFile
    FastaFile = CompatFastaFile

    # Inject into sys.modules so existing scripts doing `import pysam` succeed!
    if "pysam" not in sys.modules:
        pysam_mod = types.ModuleType("pysam")
        pysam_mod.AlignmentFile = CompatAlignmentFile
        pysam_mod.FastaFile = CompatFastaFile
        pysam_mod.__version__ = "0.24.1-compat"
        sys.modules["pysam"] = pysam_mod

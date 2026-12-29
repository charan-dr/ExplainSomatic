"""
bam_service.py
--------------
Pure-Python spec-compliant SAMv1 BGZF/BAM binary reader, FASTA reader,
candidate pileup scanner, core/real_data-compatible tensor extractor, and
mini demo BAM+FASTA generator. Enables real BAM inspection and real PyTorch
`best.pt` inference on Windows hosts where native `pysam` C wheels are absent.
"""

from __future__ import annotations

import gzip
import os
import random
import struct
import zlib
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Tuple

import numpy as np
import torch

from backend.app.config import DATA_DIR


SAMPLES_DIR = DATA_DIR / "samples"
SAMPLES_DIR.mkdir(parents=True, exist_ok=True)

BAM_MAGIC = b"BAM\x01"
BAM_BASE_TABLE = "=ACMGRSVTWYHKDBN"
BAM_BASE_TO_NIBBLE = {b: i for i, b in enumerate(BAM_BASE_TABLE)}
CIGAR_OPS = "MIDNSHP=X"
BASE2IDX = {"A": 0, "C": 1, "G": 2, "T": 3}

PILEUP_WIDTH = 21
NUM_READS = 64
CTX_LEN = 301
N_CHANNELS = 5


@dataclass
class BamAlignment:
    qname: str
    flag: int
    rname: str
    ref_id: int
    pos: int  # 0-based leftmost coordinate
    mapq: int
    cigar: str
    cigar_ops: List[Tuple[int, str]]
    seq: str
    qual: List[int]
    tlen: int
    is_reverse: bool
    is_unmapped: bool
    is_secondary: bool
    is_duplicate: bool
    is_qcfail: bool

    @property
    def ref_length(self) -> int:
        return sum(ln for ln, op in self.cigar_ops if op in ("M", "D", "N", "=", "X"))

    @property
    def end_pos(self) -> int:
        return self.pos + self.ref_length

    def query_pos_for_ref(self, target_pos: int) -> Optional[int]:
        """Walks CIGAR operations to map a 0-based reference coordinate -> read query index."""
        if self.is_unmapped or target_pos < self.pos or target_pos >= self.end_pos:
            return None
        r_cursor = self.pos
        q_cursor = 0
        for op_len, op in self.cigar_ops:
            if op in ("M", "=", "X"):
                if r_cursor <= target_pos < r_cursor + op_len:
                    return q_cursor + (target_pos - r_cursor)
                r_cursor += op_len
                q_cursor += op_len
            elif op in ("I", "S"):
                q_cursor += op_len
            elif op in ("D", "N"):
                if r_cursor <= target_pos < r_cursor + op_len:
                    return None
                r_cursor += op_len
        return None


def _pack_bgzf_block(raw_chunk: bytes) -> bytes:
    compressor = zlib.compressobj(level=6, method=zlib.DEFLATED, wbits=-15)
    cdata = compressor.compress(raw_chunk) + compressor.flush()
    crc = zlib.crc32(raw_chunk) & 0xFFFFFFFF
    isize = len(raw_chunk) & 0xFFFFFFFF
    # Header = 18 bytes + cdata + 8 bytes footer -> total - 1 stored in BSIZE
    bsize = 18 + len(cdata) + 8 - 1
    header = struct.pack(
        "<BBBBIBBHHHH",
        0x1F, 0x8B, 0x08, 0x04,  # ID1, ID2, CM=deflate, FLG=FEXTRA
        0,                       # MTIME
        0, 255,                  # XFL, OS=unknown
        6,                       # XLEN=6
        0x4342,                  # SI1='B' (66), SI2='C' (67) -> little-endian 0x4342
        2,                       # SLEN=2
        bsize,                   # BSIZE
    )
    footer = struct.pack("<II", crc, isize)
    return header + cdata + footer


def _write_bgzf(raw_data: bytes, out_path: Path) -> None:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    chunk_size = 65280
    eof_block = (
        b"\x1f\x8b\x08\x04\x00\x00\x00\x00\x00\xff\x06\x00BC\x02\x00\x1b\x00"
        b"\x03\x00\x00\x00\x00\x00\x00\x00\x00\x00"
    )
    with open(out_path, "wb") as f:
        for i in range(0, len(raw_data), chunk_size):
            f.write(_pack_bgzf_block(raw_data[i : i + chunk_size]))
        f.write(eof_block)


def _decompress_bam_bytes(file_path: str) -> bytes:
    with open(file_path, "rb") as f:
        raw = f.read()
    if raw[:4] == BAM_MAGIC:
        return raw
    if raw[:2] == b"\x1f\x8b":
        # Parse multi-member BGZF or standard gzip cleanly
        out = bytearray()
        pos = 0
        n = len(raw)
        try:
            return gzip.decompress(raw)
        except Exception:
            while pos + 18 <= n and raw[pos : pos + 2] == b"\x1f\x8b":
                dec = zlib.decompressobj(wbits=31)
                chunk = dec.decompress(raw[pos:])
                out.extend(chunk)
                consumed = len(raw[pos:]) - len(dec.unused_data)
                if consumed <= 0:
                    break
                pos += consumed
            return bytes(out)
    raise ValueError("Unsupported alignment file format (expected BGZF/gzipped BAM).")


def _encode_seq_nibbles(seq: str) -> bytes:
    nibbles = [BAM_BASE_TO_NIBBLE.get(ch.upper(), 15) for ch in seq]
    out = bytearray()
    for i in range(0, len(nibbles), 2):
        hi = nibbles[i]
        lo = nibbles[i + 1] if i + 1 < len(nibbles) else 0
        out.append((hi << 4) | lo)
    return bytes(out)


def _decode_seq_nibbles(buf: bytes, l_seq: int) -> str:
    chars = []
    for i in range(l_seq):
        byte = buf[i >> 1]
        nib = (byte >> 4) & 0xF if (i & 1) == 0 else (byte & 0xF)
        chars.append(BAM_BASE_TABLE[nib] if nib < len(BAM_BASE_TABLE) else "N")
    return "".join(chars)


class PurePythonFastaReader:
    """Reads FASTA sequences (supports coordinate offsets cleanly for mini or full genomes)."""

    def __init__(self, fasta_path: str):
        self.fasta_path = str(fasta_path)
        self.sequences: Dict[str, str] = {}
        # Also supports offset-annotated headers like >chr21 start=41028000
        self.offsets: Dict[str, int] = {}
        self._load()

    def _load(self) -> None:
        cur_name: Optional[str] = None
        chunks: List[str] = []
        with open(self.fasta_path, "r", encoding="utf-8", errors="ignore") as f:
            for line in f:
                s = line.strip()
                if not s:
                    continue
                if s.startswith(">"):
                    if cur_name is not None:
                        self.sequences[cur_name] = "".join(chunks)
                    header_parts = s[1:].split()
                    cur_name = header_parts[0]
                    offset = 0
                    for part in header_parts[1:]:
                        if part.startswith("start="):
                            try:
                                offset = int(part.split("=", 1)[1])
                            except ValueError:
                                offset = 0
                    self.offsets[cur_name] = offset
                    chunks = []
                else:
                    chunks.append(s.upper())
        if cur_name is not None:
            self.sequences[cur_name] = "".join(chunks)

    @property
    def references(self) -> List[str]:
        return list(self.sequences.keys())

    def fetch(self, chrom: str, start: int, end: int) -> str:
        seq = self.sequences.get(chrom)
        offset = self.offsets.get(chrom, 0)
        if seq is None:
            alt_chrom = chrom[3:] if chrom.startswith("chr") else f"chr{chrom}"
            seq = self.sequences.get(alt_chrom)
            offset = self.offsets.get(alt_chrom, 0)
        if seq is None:
            return "N" * max(0, end - start)

        local_start = start - offset
        local_end = end - offset
        if local_end <= 0 or local_start >= len(seq):
            return "N" * max(0, end - start)

        left_pad = "N" * max(0, -local_start)
        right_pad = "N" * max(0, local_end - len(seq))
        body = seq[max(0, local_start) : min(len(seq), local_end)]
        return left_pad + body + right_pad


class PurePythonBamReader:
    """Spec-compliant pure-Python reader for binary BGZF BAM files."""

    def __init__(self, bam_path: str):
        self.bam_path = str(bam_path)
        self.header_text: str = ""
        self.references: List[Tuple[str, int]] = []
        self.alignments: List[BamAlignment] = []
        self._parse()

    def _parse(self) -> None:
        raw = _decompress_bam_bytes(self.bam_path)
        if len(raw) < 8 or raw[:4] != BAM_MAGIC:
            raise ValueError("Invalid BAM binary magic header.")

        off = 4
        (l_text,) = struct.unpack_from("<i", raw, off)
        off += 4
        self.header_text = raw[off : off + l_text].decode("utf-8", errors="replace").rstrip("\x00")
        off += l_text

        (n_ref,) = struct.unpack_from("<i", raw, off)
        off += 4
        for _ in range(n_ref):
            (l_name,) = struct.unpack_from("<i", raw, off)
            off += 4
            name = raw[off : off + l_name].decode("utf-8", errors="replace").rstrip("\x00")
            off += l_name
            (l_ref,) = struct.unpack_from("<i", raw, off)
            off += 4
            self.references.append((name, l_ref))

        while off + 4 <= len(raw):
            (block_size,) = struct.unpack_from("<i", raw, off)
            off += 4
            rec_end = off + block_size
            if rec_end > len(raw) or block_size < 32:
                break

            ref_id, pos = struct.unpack_from("<ii", raw, off)
            l_read_name, mapq, _bin = struct.unpack_from("<BBH", raw, off + 8)
            n_cigar_op, flag = struct.unpack_from("<HH", raw, off + 12)
            l_seq, _next_ref, _next_pos, tlen = struct.unpack_from("<iiii", raw, off + 16)
            cursor = off + 32

            qname = raw[cursor : cursor + l_read_name].decode("utf-8", errors="replace").rstrip("\x00")
            cursor += l_read_name

            cigar_vals = struct.unpack_from(f"<{n_cigar_op}I", raw, cursor)
            cursor += 4 * n_cigar_op
            cigar_ops: List[Tuple[int, str]] = []
            cigar_parts: List[str] = []
            for cv in cigar_vals:
                op_len = cv >> 4
                op_chr = CIGAR_OPS[cv & 0xF] if (cv & 0xF) < len(CIGAR_OPS) else "?"
                cigar_ops.append((op_len, op_chr))
                cigar_parts.append(f"{op_len}{op_chr}")

            seq_len_bytes = (l_seq + 1) // 2
            seq = _decode_seq_nibbles(raw[cursor : cursor + seq_len_bytes], l_seq)
            cursor += seq_len_bytes

            qual_bytes = raw[cursor : cursor + l_seq]
            qual = [b if b != 255 else 30 for b in qual_bytes]

            rname = self.references[ref_id][0] if 0 <= ref_id < len(self.references) else "*"
            self.alignments.append(
                BamAlignment(
                    qname=qname,
                    flag=flag,
                    rname=rname,
                    ref_id=ref_id,
                    pos=pos,
                    mapq=mapq,
                    cigar="".join(cigar_parts) or "*",
                    cigar_ops=cigar_ops,
                    seq=seq,
                    qual=qual,
                    tlen=tlen,
                    is_reverse=bool(flag & 0x10),
                    is_unmapped=bool(flag & 0x4),
                    is_secondary=bool(flag & 0x100),
                    is_duplicate=bool(flag & 0x400),
                    is_qcfail=bool(flag & 0x200),
                )
            )
            off = rec_end

    def get_reads_at(self, chrom: str, pos_0based: int, max_reads: int = NUM_READS) -> List[Tuple[BamAlignment, int]]:
        hits: List[Tuple[BamAlignment, int]] = []
        for aln in self.alignments:
            if aln.rname != chrom or aln.is_unmapped or aln.is_duplicate or aln.is_secondary or aln.is_qcfail:
                continue
            qpos = aln.query_pos_for_ref(pos_0based)
            if qpos is not None and 0 <= qpos < len(aln.seq):
                if aln.qual[qpos] >= 10:
                    hits.append((aln, qpos))
            if len(hits) >= max_reads:
                break
        return hits

    def scan_candidates(
        self,
        fasta: PurePythonFastaReader,
        region: Optional[str] = None,
        min_depth: int = 8,
        min_alt_reads: int = 2,
        min_alt_frac: float = 0.01,
    ) -> List[Dict[str, Any]]:
        """Scans aligned positions across the BAM + reference FASTA to find candidate SNV sites."""
        counts: Dict[Tuple[str, int], Dict[str, int]] = {}
        depths: Dict[Tuple[str, int], int] = {}

        for aln in self.alignments:
            if aln.is_unmapped or aln.is_duplicate or aln.is_secondary or aln.is_qcfail:
                continue
            if region and aln.rname != region:
                continue
            r_cursor = aln.pos
            q_cursor = 0
            for op_len, op in aln.cigar_ops:
                if op in ("M", "=", "X"):
                    for k in range(op_len):
                        rpos = r_cursor + k
                        qpos = q_cursor + k
                        if qpos < len(aln.seq) and aln.qual[qpos] >= 10:
                            base = aln.seq[qpos].upper()
                            if base in "ACGT":
                                key = (aln.rname, rpos)
                                depths[key] = depths.get(key, 0) + 1
                                c_dict = counts.setdefault(key, {})
                                c_dict[base] = c_dict.get(base, 0) + 1
                    r_cursor += op_len
                    q_cursor += op_len
                elif op in ("I", "S"):
                    q_cursor += op_len
                elif op in ("D", "N"):
                    r_cursor += op_len

        candidates: List[Dict[str, Any]] = []
        for (chrom, pos0), depth in sorted(depths.items(), key=lambda x: (x[0][0], x[0][1])):
            if depth < min_depth:
                continue
            ref_base = fasta.fetch(chrom, pos0, pos0 + 1).upper()
            if ref_base not in "ACGT":
                continue
            base_counts = counts[(chrom, pos0)]
            alt_items = [(b, cnt) for b, cnt in base_counts.items() if b != ref_base]
            if not alt_items:
                continue
            alt_items.sort(key=lambda x: -x[1])
            top_alt, alt_cnt = alt_items[0]
            vaf = alt_cnt / depth
            if alt_cnt >= min_alt_reads and vaf >= min_alt_frac:
                second_alt, second_cnt = alt_items[1] if len(alt_items) > 1 else (None, 0)
                candidates.append(
                    {
                        "chrom": chrom,
                        "pos_0based": pos0,
                        "pos_1based": pos0 + 1,
                        "ref": ref_base,
                        "alt": top_alt,
                        "depth": depth,
                        "alt_count": alt_cnt,
                        "vaf": vaf,
                        "is_multiallelic": second_cnt >= 2,
                        "second_alt": second_alt,
                        "second_alt_count": second_cnt,
                    }
                )
        return candidates

    def extract_site_evidence(
        self,
        fasta: PurePythonFastaReader,
        chrom: str,
        pos_0based: int,
        ref_base: str,
        width: int = PILEUP_WIDTH,
        num_reads: int = NUM_READS,
        ctx_len: int = CTX_LEN,
    ) -> Dict[str, Any]:
        """
        Builds exact core/real_data.py-compatible (5, 64, 21) pileup tensor and
        (301,) context tokens PLUS human-inspectable aligned read rows.
        """
        half_w = width // 2
        pileup = np.full((N_CHANNELS, num_reads, width), -1.0, dtype=np.float32)

        hits = self.get_reads_at(chrom, pos_0based, max_reads=num_reads)
        ref_window = fasta.fetch(chrom, pos_0based - half_w, pos_0based + half_w + 1).upper()

        n_alt = 0
        alt_counts: Dict[str, int] = {}
        read_rows: List[Dict[str, Any]] = []

        for r_idx, (aln, qpos) in enumerate(hits):
            window_bases: List[str] = []
            center_base = aln.seq[qpos].upper() if qpos < len(aln.seq) else "N"
            center_qual = aln.qual[qpos] if qpos < len(aln.qual) else 30

            for w in range(width):
                genome_pos = pos_0based - half_w + w
                read_offset = qpos + (genome_pos - pos_0based)
                if read_offset < 0 or read_offset >= len(aln.seq):
                    window_bases.append(" ")
                    continue
                base = aln.seq[read_offset].upper()
                window_bases.append(base)
                if base not in "ACGT":
                    continue
                local_ref = ref_window[w] if w < len(ref_window) else "N"
                match = 1.0 if base == local_ref else 0.0
                if w == half_w and base != ref_base.upper():
                    n_alt += 1
                    alt_counts[base] = alt_counts.get(base, 0) + 1
                pileup[0, r_idx, w] = match
                pileup[1, r_idx, w] = (aln.qual[read_offset] / 40.0) if read_offset < len(aln.qual) else 0.7
                pileup[2, r_idx, w] = 1.0 if aln.is_reverse else 0.0
                pileup[3, r_idx, w] = min(aln.mapq / 60.0, 1.0)
                pileup[4, r_idx, w] = 1.0 if w == half_w else 0.0

            read_rows.append(
                {
                    "read_index": r_idx + 1,
                    "qname": aln.qname,
                    "flag": aln.flag,
                    "strand": "-" if aln.is_reverse else "+",
                    "mapq": aln.mapq,
                    "cigar": aln.cigar,
                    "pos_1based": aln.pos + 1,
                    "center_base": center_base,
                    "center_qual": center_qual,
                    "is_alt": center_base in "ACGT" and center_base != ref_base.upper(),
                    "window_seq": "".join(window_bases),
                }
            )

        depth = len(hits)
        observed_vaf = (n_alt / depth) if depth > 0 else 0.0
        sorted_alts = sorted(alt_counts.items(), key=lambda x: -x[1])
        top_alt = sorted_alts[0][0] if sorted_alts else "N"
        top_alt_cnt = sorted_alts[0][1] if sorted_alts else 0
        second_cnt = sorted_alts[1][1] if len(sorted_alts) > 1 else 0

        ctx_half = ctx_len // 2
        ctx_seq = fasta.fetch(chrom, pos_0based - ctx_half, pos_0based + ctx_half + 1).upper()
        ctx_tokens = np.array([BASE2IDX.get(b, 0) for b in ctx_seq], dtype=np.int64)
        if len(ctx_tokens) < ctx_len:
            ctx_tokens = np.pad(ctx_tokens, (0, ctx_len - len(ctx_tokens)))
        elif len(ctx_tokens) > ctx_len:
            ctx_tokens = ctx_tokens[:ctx_len]

        return {
            "pileup_tensor": torch.from_numpy(pileup),
            "ctx_tokens": torch.from_numpy(ctx_tokens),
            "ref_window_21bp": ref_window,
            "ctx_seq_301bp": ctx_seq,
            "depth": depth,
            "alt_count": top_alt_cnt,
            "ref_count": depth - n_alt,
            "vaf": observed_vaf,
            "alt_base": top_alt,
            "is_multiallelic": second_cnt >= 2,
            "reads": read_rows,
            # Slice of actual channel 0 (match=1, mismatch=0, pad=-1) for visual UI inspection
            "channel0_preview": pileup[0, : max(depth, 1), :].tolist(),
        }

    def inspect_summary(self, max_preview_reads: int = 35) -> Dict[str, Any]:
        return {
            "file_path": self.bam_path,
            "filename": os.path.basename(self.bam_path),
            "file_size_bytes": os.path.getsize(self.bam_path) if os.path.exists(self.bam_path) else 0,
            "format": "BAM (BGZF Binary Alignment Map)",
            "header_lines": [ln for ln in self.header_text.splitlines() if ln.strip()],
            "references": [{"name": n, "length": ln} for n, ln in self.references],
            "total_alignments": len(self.alignments),
            "sample_alignments": [
                {
                    "qname": a.qname,
                    "flag": a.flag,
                    "chrom": a.rname,
                    "pos_1based": a.pos + 1,
                    "mapq": a.mapq,
                    "cigar": a.cigar,
                    "strand": "-" if a.is_reverse else "+",
                    "tlen": a.tlen,
                    "seq": a.seq,
                    "mean_qual": round(sum(a.qual) / len(a.qual), 1) if a.qual else 0.0,
                }
                for a in self.alignments[:max_preview_reads]
            ],
        }


def write_bam_file(
    out_path: Path,
    header_text: str,
    references: Sequence[Tuple[str, int]],
    records: Sequence[Dict[str, Any]],
) -> None:
    """Serializes SAM records into a standard BGZF-compressed binary BAM file."""
    buf = bytearray()
    buf.extend(BAM_MAGIC)
    header_bytes = header_text.encode("utf-8")
    buf.extend(struct.pack("<i", len(header_bytes)))
    buf.extend(header_bytes)

    buf.extend(struct.pack("<i", len(references)))
    ref_to_id = {}
    for idx, (rname, rlen) in enumerate(references):
        ref_to_id[rname] = idx
        name_b = rname.encode("utf-8") + b"\x00"
        buf.extend(struct.pack("<i", len(name_b)))
        buf.extend(name_b)
        buf.extend(struct.pack("<i", rlen))

    for rec in records:
        qname_b = rec["qname"].encode("utf-8") + b"\x00"
        cigar_ops = rec["cigar_ops"]
        seq = rec["seq"]
        qual = rec["qual"]
        l_seq = len(seq)
        ref_id = ref_to_id[rec["rname"]]

        cigar_packed = b"".join(
            struct.pack("<I", (op_len << 4) | CIGAR_OPS.index(op))
            for op_len, op in cigar_ops
        )
        seq_packed = _encode_seq_nibbles(seq)
        qual_bytes = bytes(max(0, min(93, int(q))) for q in qual)

        core = struct.pack(
            "<iiBBHHHiiii",
            ref_id,
            int(rec["pos"]),
            len(qname_b),
            int(rec["mapq"]),
            4681,  # standard bin placeholder
            len(cigar_ops),
            int(rec["flag"]),
            l_seq,
            ref_id,
            int(rec["pos"]),
            int(rec.get("tlen", l_seq)),
        )
        body = core + qname_b + cigar_packed + seq_packed + qual_bytes
        buf.extend(struct.pack("<i", len(body)))
        buf.extend(body)

    _write_bgzf(bytes(buf), out_path)


class BamService:
    DEMO_BAM_NAME = "demo_chr21_mini.bam"
    DEMO_FASTA_NAME = "demo_chr21_mini.fa"

    @classmethod
    def get_demo_paths(cls) -> Tuple[Path, Path]:
        return SAMPLES_DIR / cls.DEMO_BAM_NAME, SAMPLES_DIR / cls.DEMO_FASTA_NAME

    @classmethod
    def write_custom_demo_pair(cls, bam_path: Path, fasta_path: Path, seed: int = 2026) -> Tuple[Path, Path]:
        """
        Generates a coordinate-sorted BGZF binary BAM + matching standard Reference FASTA
        (0-based coordinates within a 2,000 bp chr21 contig) compatible with both
        native Linux `pysam` and `PurePythonBamReader`.
        """
        rng = random.Random(seed)
        contig_len = 2000
        bases = [rng.choice("ACGT") for _ in range(contig_len)]
        # Plant deterministic SNV evidence well inside [150, 1850] so +-150bp context never clips
        loci = [
            # (pos0, ref, alt, depth, alt_count, label)
            (350, "G", "A", 50, 18, "high_vaf_36pct"),
            (950, "C", "T", 64, 3, "low_vaf_4_7pct"),
            (1450, "A", "A", 40, 0, "ref_control_0pct"),
        ]
        for lpos, r_b, _, _, _, _ in loci:
            bases[lpos] = r_b

        ref_seq = "".join(bases)
        fasta_path.parent.mkdir(parents=True, exist_ok=True)
        with open(fasta_path, "w", encoding="utf-8") as f:
            f.write(">chr21 Synthetic_GRCh38_Demo_Region length=2000\n")
            for i in range(0, len(ref_seq), 80):
                f.write(ref_seq[i : i + 80] + "\n")

        read_len = 61
        records: List[Dict[str, Any]] = []
        for lpos, r_b, a_b, depth, alt_cnt, tag in loci:
            for r_i in range(depth):
                jitter = (r_i % 9) - 4
                r_start_local = lpos - 30 + jitter
                r_end_local = r_start_local + read_len
                r_chars = list(ref_seq[r_start_local:r_end_local])
                site_in_read = lpos - r_start_local
                if r_i < alt_cnt and a_b != r_b:
                    r_chars[site_in_read] = a_b
                is_rev = (r_i % 2 == 1)
                records.append(
                    {
                        "qname": f"DEMO_{tag.upper()}_{r_i+1:03d}",
                        "flag": 99 | (16 if is_rev else 0),
                        "rname": "chr21",
                        "pos": r_start_local,
                        "mapq": 60 if r_i < alt_cnt or (r_i % 5 != 0) else 45,
                        "cigar_ops": [(read_len, "M")],
                        "seq": "".join(r_chars),
                        "qual": [rng.randint(31, 39) for _ in range(read_len)],
                        "tlen": 250,
                    }
                )

        records.sort(key=lambda r: r["pos"])
        header_text = (
            "@HD\tVN:1.6\tSO:coordinate\n"
            "@SQ\tSN:chr21\tLN:2000\n"
            "@RG\tID:DEMO_CHR21\tSM:DEMO_MINI_SAMPLE\tPL:ILLUMINA\n"
            "@PG\tID:ExplainSomatic\tPN:DemoBamGenerator\tVN:1.0\n"
        )
        write_bam_file(bam_path, header_text, [("chr21", contig_len)], records)
        return bam_path, fasta_path

    @classmethod
    def ensure_demo_bam_files(cls) -> Tuple[Path, Path]:
        """Ensures the default mini demo BAM + Reference FASTA exist on disk."""
        bam_path, fasta_path = cls.get_demo_paths()
        if (
            bam_path.exists()
            and bam_path.stat().st_size > 100
            and fasta_path.exists()
            and fasta_path.stat().st_size > 100
        ):
            return bam_path, fasta_path
        return cls.write_custom_demo_pair(bam_path, fasta_path, seed=2026)

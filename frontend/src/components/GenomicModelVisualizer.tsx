import React, { useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Dna, Cpu, Layers, Play, Pause, ArrowRight, Eye } from 'lucide-react';
import { Card } from './Card';
import { Badge } from './Badge';

interface BamReadRow {
  read_index: number;
  qname: string;
  flag: number;
  strand: string;
  mapq: number;
  cigar: string;
  pos_1based: number;
  center_base: string;
  center_qual: number;
  is_alt: boolean;
  window_seq: string;
}

interface GenomicModelVisualizerProps {
  variantKey: string;
  chrom: string;
  pos1Based: number;
  refBase: string;
  altBase: string;
  depth: number;
  altCount: number;
  vaf: number;
  probability: number;
  threshold: number;
  isCall: boolean;
  showModelDiagram?: boolean;
  hideDemoNames?: boolean;
  bamReadsData?: {
    bam_available: boolean;
    bam_filename?: string;
    ref_window_21bp?: string;
    ctx_seq_301bp?: string;
    reads?: BamReadRow[];
    channel0_preview?: number[][];
  } | null;
}

const BASE_COLORS: Record<string, string> = {
  A: 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/70 dark:text-emerald-300 dark:border-emerald-700',
  C: 'bg-sky-100 text-sky-800 border-sky-300 dark:bg-sky-950/70 dark:text-sky-300 dark:border-sky-700',
  G: 'bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950/70 dark:text-amber-300 dark:border-amber-700',
  T: 'bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-950/70 dark:text-rose-300 dark:border-rose-700',
  N: 'bg-slate-100 text-slate-500 border-slate-300 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700',
};

const TENSOR_CHANNELS = [
  { id: 0, label: 'Ch 0: Ref/Alt Match', desc: '1.0 = Matches reference base, 0.0 = ALT/mismatch (highlights Alt Count!), -1.0 = Pad' },
  { id: 1, label: 'Ch 1: Base Quality', desc: 'Phred score / 40.0 — distinguishes true low-VAF somatic alleles from sequencing noise' },
  { id: 2, label: 'Ch 2: Strand Orientation', desc: '0.0 = Forward (+), 1.0 = Reverse (-) — checks bidirectional strand support' },
  { id: 3, label: 'Ch 3: Mapping Quality', desc: 'MAPQ / 60.0 — downweights ambiguous / repetitive read alignments' },
  { id: 4, label: 'Ch 4: Center Locus Marker', desc: '1.0 strictly at offset 0 bp (candidate SNV column), 0.0 elsewhere' },
];

export const GenomicModelVisualizer: React.FC<GenomicModelVisualizerProps> = ({
  variantKey,
  chrom,
  pos1Based,
  refBase,
  altBase,
  depth,
  altCount,
  vaf,
  probability,
  threshold,
  isCall,
  showModelDiagram = false,
  hideDemoNames = true,
  bamReadsData,
}) => {
  const prefersReduced = useReducedMotion();
  const [animatingSeq, setAnimatingSeq] = useState(true);
  const [activeChannel, setActiveChannel] = useState<number>(0);

  const hasRealBamReads = Boolean(bamReadsData?.bam_available && bamReadsData?.reads?.length);
  const realReads = bamReadsData?.reads || [];

  // Build reference 21-bp window (exact FASTA when BAM/FASTA exists, or explicit placeholder '?' flanks around real REF center when raw BAM isn't mounted)
  const refWindow = useMemo(() => {
    if (bamReadsData?.ref_window_21bp && bamReadsData.ref_window_21bp.length === 21) {
      return bamReadsData.ref_window_21bp.split('');
    }
    const arr = Array.from({ length: 21 }, () => '·');
    arr[10] = refBase || 'N';
    return arr;
  }, [bamReadsData?.ref_window_21bp, refBase]);

  // Display up to 16 stacked reads so ALT reads appear clearly alongside REF reads
  const displayReads = useMemo(() => {
    if (hasRealBamReads) {
      const altFirst = [...realReads].sort((a, b) => Number(b.is_alt) - Number(a.is_alt));
      return altFirst.slice(0, 14);
    }
    // Proportional read-count visualization (strictly labeled as derived from stored depth & alt_count)
    const shownTotal = Math.min(Math.max(depth, 1), 14);
    const shownAlt =
      altCount > 0 ? Math.max(1, Math.min(shownTotal, Math.round((altCount / Math.max(depth, 1)) * shownTotal))) : 0;
    return Array.from({ length: shownTotal }).map((_, i) => {
      const isAltRow = i < shownAlt;
      return {
        read_index: i + 1,
        qname: isAltRow ? `ALT_SUPPORT_#${i + 1}` : `REF_MATCH_#${i - shownAlt + 1}`,
        flag: isAltRow && i % 2 === 1 ? 115 : 99,
        strand: i % 2 === 1 ? '-' : '+',
        mapq: 60,
        cigar: '101M',
        pos_1based: pos1Based - 10,
        center_base: isAltRow ? altBase : refBase,
        center_qual: 36,
        is_alt: isAltRow,
        window_seq: Array.from({ length: 21 }, (_, col) =>
          col === 10 ? (isAltRow ? altBase : refBase) : '·'
        ).join(''),
      } as BamReadRow;
    });
  }, [hasRealBamReads, realReads, depth, altCount, refBase, altBase, pos1Based]);

  // Build 16x21 tensor slice illustration for selected channel
  const tensorRows = Math.min(Math.max(depth, 8), 16);
  const altRowsInTensor =
    altCount > 0 ? Math.max(1, Math.min(tensorRows, Math.round((altCount / Math.max(depth, 1)) * tensorRows))) : 0;

  return (
    <div className="space-y-6">
      {/* 1. Animated Genomic Sequence & Pileup Read Stack */}
      <Card
        title="Read Alignment Window"
        subtitle={
          hasRealBamReads
            ? `${bamReadsData?.bam_filename} (${chrom}:${pos1Based})`
            : `${chrom}:${pos1Based} (${altCount} / ${depth} alt reads)`
        }
        action={
          <div className="flex items-center gap-2">
            <Badge variant={hasRealBamReads ? 'success' : 'accent'} size="sm">
              Alt Count: {altCount} / {depth} reads
            </Badge>
            {!prefersReduced && (
              <button
                type="button"
                onClick={() => setAnimatingSeq((v) => !v)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700"
              >
                {animatingSeq ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                {animatingSeq ? 'Pause Scan' : 'Animate Scan'}
              </button>
            )}
          </div>
        }
      >
        <div className="relative overflow-x-auto pb-2">
          {/* Scanning light beam animation across the 21-bp genomic sequence */}
          {animatingSeq && !prefersReduced && (
            <motion.div
              aria-hidden="true"
              className="pointer-events-none absolute top-0 bottom-0 w-10 bg-gradient-to-r from-transparent via-tealAccent-400/20 to-transparent z-10"
              animate={{ left: ['12%', '92%', '12%'] }}
              transition={{ duration: 4.5, repeat: Infinity, ease: 'easeInOut' }}
            />
          )}

          <div className="min-w-[700px] space-y-2 font-mono text-xs">
            {/* Coordinate offsets (-10 .. +10 bp) */}
            <div className="flex items-center">
              <div className="w-40 shrink-0 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                Genomic Offset
              </div>
              <div className="flex-1 grid gap-1 text-center" style={{ gridTemplateColumns: 'repeat(21, minmax(0, 1fr))' }}>
                {Array.from({ length: 21 }).map((_, idx) => {
                  const off = idx - 10;
                  return (
                    <div
                      key={idx}
                      className={`text-[10px] ${
                        off === 0
                          ? 'font-bold text-rose-600 dark:text-rose-400'
                          : 'text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      {off === 0 ? '0' : off % 5 === 0 ? (off > 0 ? `+${off}` : off) : ''}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Reference Sequence Track */}
            <div className="flex items-center py-1.5 px-2 rounded-lg bg-slate-100/90 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700">
              <div className="w-38 pr-2 shrink-0 font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                <Dna className="w-3.5 h-3.5 text-clinical-600 dark:text-clinical-400" />
                <span>GRCh38 Ref</span>
              </div>
              <div className="flex-1 grid gap-1" style={{ gridTemplateColumns: 'repeat(21, minmax(0, 1fr))' }}>
                {refWindow.map((b, idx) => {
                  const isCenter = idx === 10;
                  return (
                    <motion.div
                      key={idx}
                      initial={prefersReduced ? false : { opacity: 0, y: -4 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: prefersReduced ? 0 : 0.2, delay: prefersReduced ? 0 : idx * 0.025 }}
                      className={`h-6 rounded flex items-center justify-center font-bold border text-[11px] ${
                        BASE_COLORS[b] || BASE_COLORS.N
                      } ${isCenter ? 'ring-2 ring-clinical-500 dark:ring-clinical-400 scale-105' : ''}`}
                    >
                      {b}
                    </motion.div>
                  );
                })}
              </div>
            </div>

            {/* Aligned Reads Stack */}
            <div className="space-y-1">
              {displayReads.map((read, rIdx) => (
                <motion.div
                  key={`${read.qname}-${rIdx}`}
                  initial={prefersReduced ? false : { opacity: 0, x: -8 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{
                    duration: prefersReduced ? 0 : 0.22,
                    delay: prefersReduced ? 0 : rIdx * 0.03,
                  }}
                  className={`flex items-center px-2 py-0.5 rounded ${
                    read.is_alt
                      ? 'bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200/70 dark:border-rose-800/60'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="w-38 pr-2 shrink-0 flex items-center justify-between gap-1 text-[10px]">
                    <span
                      className={`truncate max-w-[104px] ${
                        read.is_alt
                          ? 'font-bold text-rose-700 dark:text-rose-300'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                      title={
                        hideDemoNames && read.qname.startsWith('DEMO_')
                          ? `Read #${read.read_index}`
                          : read.qname
                      }
                    >
                      {hideDemoNames && read.qname.startsWith('DEMO_')
                        ? `Read #${read.read_index}`
                        : read.qname}
                    </span>
                    <span className="px-1 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                      {read.strand}
                    </span>
                  </div>

                  <div className="flex-1 grid gap-1" style={{ gridTemplateColumns: 'repeat(21, minmax(0, 1fr))' }}>
                    {read.window_seq.split('').map((ch, colIdx) => {
                      const isCenter = colIdx === 10;
                      const refAtCol = refWindow[colIdx];
                      const isMismatch =
                        ch !== ' ' &&
                        ch !== '·' &&
                        ((isCenter && read.is_alt) || (refAtCol !== '·' && ch !== refAtCol));

                      return (
                        <div
                          key={colIdx}
                          className={`h-5 rounded-[3px] flex items-center justify-center text-[10px] ${
                            isMismatch
                              ? 'bg-rose-600 text-white font-bold shadow-sm ring-1 ring-rose-400'
                              : isCenter
                              ? 'bg-emerald-100/90 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 font-semibold border border-emerald-300 dark:border-emerald-700'
                              : ch === ' '
                              ? 'opacity-20'
                              : 'text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-900/60'
                          }`}
                        >
                          {isMismatch || isCenter ? ch : ch === '·' ? '·' : ch}
                        </div>
                      );
                    })}
                  </div>
                </motion.div>
              ))}
            </div>
          </div>
        </div>
      </Card>

      {/* 2. Picture Showing Alt Count & How the Dual-Stream Model Sees It */}
      {showModelDiagram && (
        <Card
        title="How the Model Sees Alt Count &amp; Genomic Sequence"
        subtitle={`Visual architecture mapping ${variantKey} (Alt Count = ${altCount} / ${depth} reads -> VAF ${(
          vaf * 100
        ).toFixed(1)}%) into ExplainSomaticModel`}
        action={<Badge variant="primary" size="sm">5×64×21 + 301-bp Fusion</Badge>}
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          {/* Step A: Raw Alt Count Summary */}
          <div className="lg:col-span-3 p-4 rounded-xl glass-subtle flex flex-col justify-between space-y-3">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                1. Raw Alignment Signal
              </div>
              <div className="text-sm font-bold text-slate-900 dark:text-white">
                Alt Count = <span className="text-rose-600 dark:text-rose-400 font-mono">{altCount}</span> reads
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                Out of <strong>{depth}</strong> reads covering offset <code>0</code>,{' '}
                <strong>{altCount}</strong> carry <code>{altBase}</code> instead of <code>{refBase}</code>{' '}
                (VAF <strong>{(vaf * 100).toFixed(2)}%</strong>).
              </p>
            </div>

            {/* Visual Alt vs Ref read fraction bar */}
            <div className="space-y-1.5">
              <div className="flex justify-between text-[11px] font-mono text-slate-600 dark:text-slate-300">
                <span>ALT: {altCount}</span>
                <span>REF: {Math.max(0, depth - altCount)}</span>
              </div>
              <div className="w-full h-3 rounded-full bg-emerald-200 dark:bg-emerald-950/80 overflow-hidden flex border border-slate-200 dark:border-slate-700">
                <motion.div
                  initial={prefersReduced ? false : { width: 0 }}
                  animate={{ width: `${Math.min(100, Math.max(altCount > 0 ? 4 : 0, vaf * 100))}%` }}
                  transition={{ duration: prefersReduced ? 0 : 0.7 }}
                  className="bg-rose-500 h-full"
                />
              </div>
            </div>
          </div>

          {/* Step B: Interactive 5-Channel Tensor Encoding Picture */}
          <div className="lg:col-span-5 p-4 rounded-xl glass-subtle space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1">
                <Layers className="w-3.5 h-3.5 text-clinical-600 dark:text-clinical-400" />
                2. Tensor Seen by Stream A (5×64×21)
              </div>
            </div>

            <div className="flex flex-wrap gap-1">
              {TENSOR_CHANNELS.map((ch) => (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => setActiveChannel(ch.id)}
                  className={`px-2 py-1 rounded text-[10px] font-semibold border transition-colors ${
                    activeChannel === ch.id
                      ? 'bg-clinical-600 text-white border-clinical-600'
                      : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  Ch {ch.id}
                </button>
              ))}
            </div>

            <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
              {TENSOR_CHANNELS[activeChannel].desc}
            </p>

            {/* Visual miniature 2D slice for selected channel */}
            <div className="p-2 rounded-lg bg-slate-900/95 border border-slate-700 space-y-[2px]">
              {Array.from({ length: tensorRows }).map((_, rIdx) => (
                <div key={rIdx} className="grid gap-[2px]" style={{ gridTemplateColumns: 'repeat(21, minmax(0, 1fr))' }}>
                  {Array.from({ length: 21 }).map((__, cIdx) => {
                    const isCenter = cIdx === 10;
                    const isAltRead = rIdx < altRowsInTensor;
                    let color = 'bg-slate-700/70';

                    if (activeChannel === 0) {
                      color =
                        isCenter && isAltRead
                          ? 'bg-rose-500 shadow-[0_0_6px_rgba(244,63,94,0.85)]'
                          : 'bg-emerald-500/45';
                    } else if (activeChannel === 1) {
                      color = isAltRead ? 'bg-amber-400/90' : 'bg-amber-400/55';
                    } else if (activeChannel === 2) {
                      color = rIdx % 2 === 1 ? 'bg-indigo-400/80' : 'bg-cyan-400/50';
                    } else if (activeChannel === 3) {
                      color = 'bg-sky-400/75';
                    } else if (activeChannel === 4) {
                      color = isCenter ? 'bg-tealAccent-400' : 'bg-slate-800';
                    }

                    return (
                      <div
                        key={cIdx}
                        className={`h-2 rounded-[1px] ${color} ${
                          isCenter ? 'ring-1 ring-white/50' : ''
                        }`}
                      />
                    );
                  })}
                </div>
              ))}
              <div className="flex justify-between text-[9px] font-mono text-slate-400 pt-1">
                <span>-10 bp</span>
                <span className="text-rose-400 font-bold">
                  Offset 0 ({altRowsInTensor} ALT / {tensorRows} shown rows)
                </span>
                <span>+10 bp</span>
              </div>
            </div>
          </div>

          {/* Step C: Dual-Stream Neural Processing & Score */}
          <div className="lg:col-span-4 p-4 rounded-xl glass-subtle flex flex-col justify-between space-y-3">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1">
              <Cpu className="w-3.5 h-3.5 text-tealAccent-600 dark:text-tealAccent-400" />
              3. Model Fusion &amp; Decision
            </div>

            <div className="space-y-2 text-[11px]">
              <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-between">
                <div>
                  <div className="font-bold text-slate-800 dark:text-slate-100">Stream A: CNN Encoder</div>
                  <div className="text-slate-500 dark:text-slate-400">3×3 Conv2d → Grad-CAM + 128-d</div>
                </div>
                <ArrowRight className="w-4 h-4 text-clinical-500 shrink-0" />
              </div>

              <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-between">
                <div>
                  <div className="font-bold text-slate-800 dark:text-slate-100">Stream B: 6-Layer Transformer</div>
                  <div className="text-slate-500 dark:text-slate-400">301-bp DNA context → Cross-Attn</div>
                </div>
                <ArrowRight className="w-4 h-4 text-tealAccent-500 shrink-0" />
              </div>

              <div
                className={`p-3 rounded-lg border flex items-center justify-between ${
                  isCall
                    ? 'bg-emerald-50/90 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-700'
                    : 'bg-slate-100 dark:bg-slate-800/80 border-slate-300 dark:border-slate-700'
                }`}
              >
                <div>
                  <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <Eye className="w-3.5 h-3.5 text-clinical-600 dark:text-clinical-400" />
                    Score: <span className="font-mono">{probability.toFixed(4)}</span>
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400">
                    Cutoff {threshold.toFixed(4)} →{' '}
                    <strong>{isCall ? 'SOMATIC CALL' : 'NON-VARIANT'}</strong>
                  </div>
                </div>
                <Badge variant={isCall ? 'success' : 'neutral'} size="sm">
                  {(probability * 100).toFixed(1)}%
                </Badge>
              </div>
            </div>
          </div>
        </div>
        </Card>
      )}
    </div>
  );
};

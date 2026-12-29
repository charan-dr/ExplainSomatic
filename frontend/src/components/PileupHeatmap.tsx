import React, { useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';

interface PileupHeatmapProps {
  heatmap: number[][]; // 64 reads x 21 base window
  topReads?: Array<number | [number, number]>;
  title?: string;
}

export const PileupHeatmap: React.FC<PileupHeatmapProps> = ({
  heatmap,
  topReads = [],
  title = 'Grad-CAM Read Pileup Attribution (64 Reads × 21 bp)',
}) => {
  const prefersReduced = useReducedMotion();
  const topReadSet = new Set(topReads.map((r) => (Array.isArray(r) ? r[0] : r)));
  const [hoveredCell, setHoveredCell] = useState<{
    read: number;
    pos: number;
    score: number;
  } | null>(null);

  if (!heatmap || heatmap.length === 0) {
    return (
      <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400 glass-subtle rounded-lg">
        No Grad-CAM pileup attribution data available for this candidate.
      </div>
    );
  }

  const numReads = heatmap.length;
  const numCols = heatmap[0].length;
  const centerCol = Math.floor(numCols / 2);

  // Map scalar [0, 1] -> clinical amber/rose intensity
  const getColor = (val: number) => {
    const clamped = Math.max(0, Math.min(1, val));
    if (clamped < 0.05) return 'rgb(248, 250, 252)';
    if (clamped < 0.3) return `rgba(253, 224, 71, ${0.35 + clamped * 1.4})`;
    if (clamped < 0.65) return `rgba(249, 115, 22, ${0.45 + clamped * 0.7})`;
    return `rgba(225, 29, 72, ${0.65 + clamped * 0.35})`;
  };

  return (
    <div className="glass-card rounded-xl p-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
        <div>
          <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</h4>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Column-wise pileup gradient attribution around candidate SNV offset (0 bp)
          </p>
        </div>
        {hoveredCell ? (
          <div className="text-xs bg-slate-900 dark:bg-slate-800 text-white px-3 py-1.5 rounded-md font-mono shadow-sm border border-slate-700">
            Read #{hoveredCell.read + 1} | Offset{' '}
            {hoveredCell.pos - centerCol > 0
              ? `+${hoveredCell.pos - centerCol}`
              : hoveredCell.pos - centerCol}{' '}
            bp | Grad-CAM: {(hoveredCell.score * 100).toFixed(1)}%
          </div>
        ) : (
          <div className="text-[11px] text-slate-400 dark:text-slate-500 font-mono">
            Hover cell to inspect read &amp; base offset
          </div>
        )}
      </div>

      <div className="relative overflow-x-auto max-h-[340px] overflow-y-auto pb-2 pr-1">
        {!prefersReduced && (
          <motion.div
            key={`${numReads}-${numCols}`}
            aria-hidden="true"
            initial={{ x: '-5%', opacity: 0.7 }}
            animate={{ x: '105%', opacity: 0 }}
            transition={{ duration: 0.75, ease: 'easeOut' }}
            className="pointer-events-none absolute top-6 bottom-2 w-8 bg-gradient-to-r from-transparent via-tealAccent-400/25 to-transparent z-10"
          />
        )}

        <div className="inline-block min-w-full">
          {/* Column Header */}
          <div className="flex items-center mb-1 pl-12">
            {Array.from({ length: numCols }).map((_, c) => {
              const offset = c - centerCol;
              const isCenter = c === centerCol;
              return (
                <div
                  key={c}
                  className={`w-4 text-center text-[10px] font-mono leading-none ${
                    isCenter
                      ? 'font-bold text-clinical-600 dark:text-clinical-400 underline'
                      : 'text-slate-400 dark:text-slate-500'
                  }`}
                >
                  {offset === 0 ? '0' : offset % 5 === 0 ? offset : ''}
                </div>
              );
            })}
          </div>

          {/* Grid Rows (Reads) */}
          <div className="space-y-[2px]">
            {heatmap.map((readRow, readIdx) => {
              const isTopRead = topReadSet.has(readIdx);
              return (
                <div key={readIdx} className="flex items-center">
                  <div
                    className={`w-12 pr-2 text-right text-[10px] font-mono select-none ${
                      isTopRead
                        ? 'text-amber-700 dark:text-amber-400 font-bold'
                        : 'text-slate-400 dark:text-slate-500'
                    }`}
                  >
                    R{readIdx + 1}
                    {isTopRead ? ' ★' : ''}
                  </div>
                  <div className="flex gap-[1px]">
                    {readRow.map((val, colIdx) => (
                      <motion.div
                        key={colIdx}
                        initial={prefersReduced ? false : { opacity: 0, scale: 0.85 }}
                        animate={{ opacity: 1, scale: 1 }}
                        transition={{
                          duration: prefersReduced ? 0 : 0.16,
                          delay: prefersReduced ? 0 : colIdx * 0.015,
                        }}
                        className={`w-4 h-2.5 rounded-[1px] transition-transform hover:scale-125 hover:z-10 cursor-pointer ${
                          colIdx === centerCol ? 'ring-1 ring-clinical-400 dark:ring-clinical-500' : ''
                        }`}
                        style={{ backgroundColor: getColor(val) }}
                        onMouseEnter={() =>
                          setHoveredCell({ read: readIdx, pos: colIdx, score: val })
                        }
                        onMouseLeave={() => setHoveredCell(null)}
                      />
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Legend */}
      <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
        <div className="flex items-center space-x-2">
          <span>Attribution: Low (0.0)</span>
          <div className="h-2.5 w-28 rounded bg-gradient-to-r from-slate-100 via-amber-300 to-rose-600" />
          <span>High (1.0)</span>
        </div>
        <div className="flex items-center space-x-4 text-[11px]">
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 border border-clinical-500 inline-block rounded-xs" />
            Center candidate locus
          </span>
          <span className="flex items-center gap-1.5 text-amber-700 dark:text-amber-400">
            <span className="w-2 h-2 rounded-full bg-amber-500 inline-block" />
            Top predictive read
          </span>
        </div>
      </div>
    </div>
  );
};

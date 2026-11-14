import React, { useState } from 'react';

interface PileupHeatmapProps {
  heatmap: number[][]; // 64 rows (reads) x 21 cols (window)
  topReads?: [number, number][];
  title?: string;
}

export const PileupHeatmap: React.FC<PileupHeatmapProps> = ({
  heatmap,
  topReads = [],
  title = "Grad-CAM Pileup Feature Attribution (Stream A)",
}) => {
  const [hoveredCell, setHoveredCell] = useState<{
    read: number;
    pos: number;
    score: number;
  } | null>(null);

  if (!heatmap || heatmap.length === 0) {
    return (
      <div className="p-8 text-center text-slate-400 bg-slate-50 rounded-lg border border-slate-200">
        No Grad-CAM pileup attribution data available.
      </div>
    );
  }

  const numReads = heatmap.length;
  const windowWidth = heatmap[0]?.length || 21;
  const centerCol = Math.floor(windowWidth / 2); // column 10

  // Color mapping: 0.0 -> pale light blue/slate, 0.5 -> amber/orange, 1.0 -> intense crimson
  const getColor = (value: number) => {
    if (value <= 0.05) return 'rgb(241, 245, 249)'; // slate-100
    if (value <= 0.25) {
      const t = (value - 0.05) / 0.20;
      return `rgb(${Math.round(186 + t * 40)}, ${Math.round(230 - t * 40)}, ${Math.round(253 - t * 60)})`;
    }
    if (value <= 0.60) {
      const t = (value - 0.25) / 0.35;
      return `rgb(${Math.round(253 - t * 10)}, ${Math.round(186 - t * 50)}, ${Math.round(116 - t * 70)})`;
    }
    const t = (value - 0.60) / 0.40;
    return `rgb(${Math.round(239 + t * 16)}, ${Math.round(68 - t * 40)}, ${Math.round(68 - t * 40)})`;
  };

  const topReadIndices = new Set(topReads.map(([idx]) => idx));

  return (
    <div className="bg-white p-5 border border-slate-200 rounded-xl shadow-xs">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-slate-100 gap-2">
        <div>
          <h4 className="text-sm font-semibold text-slate-800">{title}</h4>
          <p className="text-xs text-slate-500">
            Grid of {numReads} aligned reads &times; {windowWidth}bp genomic window centered at offset 0.
          </p>
        </div>
        {hoveredCell ? (
          <div className="text-xs font-mono bg-slate-100 px-3 py-1.5 rounded-md border border-slate-200 text-slate-700">
            Read #{hoveredCell.read} &bull; Offset {hoveredCell.pos - centerCol > 0 ? `+${hoveredCell.pos - centerCol}` : hoveredCell.pos - centerCol}bp &bull; Grad-CAM: <strong>{hoveredCell.score.toFixed(4)}</strong>
          </div>
        ) : (
          <div className="text-xs text-slate-400 italic">Hover over cells to inspect evidence attribution</div>
        )}
      </div>

      <div className="mt-4 overflow-x-auto">
        <div className="inline-block min-w-full">
          {/* Header offsets */}
          <div className="flex text-[10px] font-mono text-slate-400 mb-1 pl-12">
            {Array.from({ length: windowWidth }).map((_, colIdx) => {
              const offset = colIdx - centerCol;
              return (
                <div
                  key={colIdx}
                  className={`w-4 text-center ${offset === 0 ? 'font-bold text-clinical-600 bg-clinical-50 rounded' : ''}`}
                >
                  {offset === 0 ? '0' : offset % 5 === 0 ? offset : ''}
                </div>
              );
            })}
          </div>

          {/* Grid rows */}
          <div className="space-y-[1px]">
            {heatmap.slice(0, 64).map((row, readIdx) => {
              const isTop = topReadIndices.has(readIdx);
              return (
                <div key={readIdx} className="flex items-center">
                  <div
                    className={`w-12 text-[10px] font-mono text-right pr-2 select-none ${
                      isTop ? 'font-bold text-amber-600' : 'text-slate-400'
                    }`}
                  >
                    R{readIdx}
                  </div>
                  <div className="flex space-x-[1px]">
                    {row.map((val, colIdx) => (
                      <div
                        key={colIdx}
                        className={`w-4 h-2.5 rounded-[1px] transition-transform hover:scale-125 hover:z-10 cursor-pointer ${
                          colIdx === centerCol ? 'ring-1 ring-clinical-400' : ''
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
      <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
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
          <span className="flex items-center gap-1.5 text-amber-700">
            <span className="w-2 h-2 rounded-full bg-amber-500 inline-block" />
            Top predictive read
          </span>
        </div>
      </div>
    </div>
  );
};

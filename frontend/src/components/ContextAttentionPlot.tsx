import React from 'react';
import { useReducedMotion } from 'framer-motion';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ReferenceLine,
  ReferenceDot,
  CartesianGrid,
} from 'recharts';

interface ContextAttentionPlotProps {
  attention: number[]; // Length 301 (-150 to +150 bp)
  topOffsets?: Array<number | [number, number]>;
}

export const ContextAttentionPlot: React.FC<ContextAttentionPlotProps> = ({
  attention,
  topOffsets = [],
}) => {
  const prefersReduced = useReducedMotion();

  if (!attention || attention.length === 0) {
    return (
      <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400 glass-subtle rounded-lg">
        No Transformer cross-attention profile available for this candidate.
      </div>
    );
  }

  const half = Math.floor(attention.length / 2);
  const data = attention.map((val, idx) => ({
    offset: idx - half,
    attention: val,
    percent: Number((val * 100).toFixed(3)),
  }));

  const normalizedTopOffsets = topOffsets.map((o) => (Array.isArray(o) ? o[0] : o));

  const highlightedOffsets = (normalizedTopOffsets.length > 0
    ? normalizedTopOffsets.slice(0, 5)
    : [...data]
        .sort((a, b) => b.attention - a.attention)
        .slice(0, 5)
        .map((d) => d.offset)
  );

  const topPoints = highlightedOffsets
    .map((off) => data.find((d) => d.offset === off))
    .filter((d): d is { offset: number; attention: number; percent: number } => Boolean(d));

  return (
    <div className="glass-card rounded-xl p-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-4 gap-2">
        <div>
          <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Sequence Context Transformer Cross-Attention Profile (&plusmn;{half} bp)
          </h4>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Relative positional importance weights across 301-bp genomic sequence window
          </p>
        </div>

        {highlightedOffsets.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Top-5 Offsets:
            </span>
            {highlightedOffsets.map((offset, idx) => (
              <span
                key={idx}
                className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-tealAccent-50 dark:bg-tealAccent-950/70 text-tealAccent-700 dark:text-tealAccent-300 border border-tealAccent-200 dark:border-tealAccent-700 inline-flex items-center gap-1"
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full bg-rose-500 ${
                    prefersReduced ? '' : 'attention-pulse'
                  }`}
                />
                {offset > 0 ? `+${offset}` : offset} bp
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="h-64 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 10, right: 20, left: 0, bottom: 5 }}>
            <defs>
              <linearGradient id="attentionGradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#0d9488" stopOpacity={0.45} />
                <stop offset="95%" stopColor="#0d9488" stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
            <XAxis
              dataKey="offset"
              type="number"
              domain={[-half, half]}
              tickFormatter={(val) => `${val > 0 ? `+${val}` : val}`}
              tick={{ fontSize: 11, fill: '#94a3b8' }}
              stroke="#64748b"
            />
            <YAxis
              tick={{ fontSize: 11, fill: '#94a3b8' }}
              stroke="#64748b"
              tickFormatter={(val) => val.toFixed(3)}
              width={50}
            />
            <Tooltip
              content={({ active, payload }) => {
                if (active && payload && payload.length) {
                  const pt = payload[0].payload;
                  return (
                    <div className="bg-slate-900 text-white p-2.5 rounded-lg text-xs font-mono shadow-lg border border-slate-700">
                      <div>
                        Genomic Offset:{' '}
                        <strong>{pt.offset > 0 ? `+${pt.offset}` : pt.offset} bp</strong>
                      </div>
                      <div className="text-tealAccent-300">
                        Attention Weight: <strong>{pt.attention.toFixed(5)}</strong>
                      </div>
                    </div>
                  );
                }
                return null;
              }}
            />
            <ReferenceLine
              x={0}
              stroke="#e11d48"
              strokeDasharray="3 3"
              label={{
                value: 'SNV Locus (0)',
                position: 'top',
                fill: '#e11d48',
                fontSize: 11,
                fontWeight: 'bold',
              }}
            />
            <Area
              type="monotone"
              dataKey="attention"
              stroke="#0d9488"
              strokeWidth={2}
              fillOpacity={1}
              fill="url(#attentionGradient)"
              isAnimationActive={!prefersReduced}
              animationDuration={900}
              animationEasing="ease-out"
            />
            {topPoints.map((pt, i) => (
              <ReferenceDot
                key={`top-pt-${pt.offset}-${i}`}
                x={pt.offset}
                y={pt.attention}
                r={5}
                fill="#f43f5e"
                stroke="#ffffff"
                strokeWidth={1.5}
                className={prefersReduced ? '' : 'attention-pulse'}
              />
            ))}
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};

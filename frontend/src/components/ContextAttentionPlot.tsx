import React from 'react';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  ReferenceLine,
} from 'recharts';

interface ContextAttentionPlotProps {
  attention: number[]; // 301 points
  topOffsets?: [number, number][];
}

export const ContextAttentionPlot: React.FC<ContextAttentionPlotProps> = ({
  attention,
  topOffsets = [],
}) => {
  if (!attention || attention.length === 0) {
    return (
      <div className="p-8 text-center text-slate-400 bg-slate-50 rounded-lg border border-slate-200">
        No cross-attention sequence context available.
      </div>
    );
  }

  const centerIdx = Math.floor(attention.length / 2); // 150

  const data = attention.map((val, idx) => ({
    offset: idx - centerIdx,
    attention: Number(val.toFixed(4)),
    pos: idx,
  }));

  return (
    <div className="bg-white p-5 border border-slate-200 rounded-xl shadow-xs">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-slate-100 mb-4">
        <div>
          <h4 className="text-sm font-semibold text-slate-800">
            Cross-Attention Sequence Context (&plusmn;150bp)
          </h4>
          <p className="text-xs text-slate-500">
            Stream B sequence attention weights queried by Stream A pileup evidence vector.
          </p>
        </div>
        {topOffsets.length > 0 && (
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[11px] text-slate-500 font-medium">Top context offsets:</span>
            {topOffsets.slice(0, 3).map(([offset, score], i) => (
              <span
                key={i}
                className="text-[11px] font-mono bg-teal-50 text-teal-700 px-2 py-0.5 rounded border border-teal-200"
              >
                {offset > 0 ? `+${offset}` : offset}bp ({score.toFixed(3)})
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="h-48 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
            <defs>
              <linearGradient id="attentionGradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#0d9488" stopOpacity={0.4} />
                <stop offset="95%" stopColor="#0d9488" stopOpacity={0.0} />
              </linearGradient>
            </defs>
            <XAxis
              dataKey="offset"
              tickLine={false}
              axisLine={{ stroke: '#e2e8f0' }}
              tick={{ fontSize: 11, fill: '#64748b' }}
              tickFormatter={(v) => (v === 0 ? 'Site (0)' : `${v}bp`)}
              interval={49}
            />
            <YAxis
              tickLine={false}
              axisLine={{ stroke: '#e2e8f0' }}
              tick={{ fontSize: 11, fill: '#64748b' }}
              domain={[0, 1]}
            />
            <Tooltip
              content={({ active, payload }) => {
                if (active && payload && payload.length) {
                  const item = payload[0].payload;
                  return (
                    <div className="bg-slate-900 text-white p-2.5 rounded-lg text-xs shadow-lg font-mono">
                      <div>Offset: {item.offset > 0 ? `+${item.offset}` : item.offset} bp</div>
                      <div className="text-teal-300 font-bold">Attention: {item.attention}</div>
                    </div>
                  );
                }
                return null;
              }}
            />
            <ReferenceLine x={0} stroke="#0284c7" strokeDasharray="3 3" label={{ value: 'Candidate Locus', position: 'top', fill: '#0284c7', fontSize: 10 }} />
            <Area
              type="monotone"
              dataKey="attention"
              stroke="#0d9488"
              strokeWidth={2}
              fillOpacity={1}
              fill="url(#attentionGradient)"
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};

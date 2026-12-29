import React, { useMemo, useState } from 'react';
import { Search } from 'lucide-react';

export interface BamAlignmentRecord {
  qname: string;
  flag: number;
  chrom: string;
  pos_1based: number;
  mapq: number;
  cigar: string;
  strand: string;
  tlen: number;
  seq: string;
  mean_qual: number;
}

export interface BamSummary {
  filename: string;
  file_size_bytes: number;
  format: string;
  header_lines: string[];
  references: { name: string; length: number }[];
  total_alignments: number;
  sample_alignments: BamAlignmentRecord[];
}

interface BamDataViewerProps {
  summary: BamSummary;
}

export const BamDataViewer: React.FC<BamDataViewerProps> = ({ summary }) => {
  const [query, setQuery] = useState('');

  const filteredReads = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return summary.sample_alignments;
    return summary.sample_alignments.filter(
      (r) =>
        r.qname.toLowerCase().includes(q) ||
        String(r.pos_1based).includes(q) ||
        r.seq.toLowerCase().includes(q)
    );
  }, [summary.sample_alignments, query]);

  return (
    <div className="space-y-3 pt-2">
      <div className="flex items-center justify-between gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter QNAME, POS, or sequence..."
            className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
          />
        </div>
        <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
          Showing {filteredReads.length} of {summary.total_alignments} reads ({summary.filename})
        </span>
      </div>

      <div className="overflow-x-auto max-h-64 overflow-y-auto border border-slate-200 dark:border-slate-800 rounded-xl">
        <table className="w-full text-left text-[11px] font-mono">
          <thead className="bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300 sticky top-0 border-b border-slate-200 dark:border-slate-800">
            <tr>
              <th className="px-3 py-2">QNAME</th>
              <th className="px-2 py-2">FLAG</th>
              <th className="px-2 py-2">RNAME</th>
              <th className="px-3 py-2">POS</th>
              <th className="px-2 py-2">MAPQ</th>
              <th className="px-2 py-2">CIGAR</th>
              <th className="px-2 py-2">STR</th>
              <th className="px-2 py-2">QUAL</th>
              <th className="px-3 py-2">SEQ</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {filteredReads.map((r, i) => (
              <tr key={`${r.qname}-${i}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                <td className="px-3 py-1.5 font-semibold text-clinical-700 dark:text-clinical-400 whitespace-nowrap">
                  {r.qname}
                </td>
                <td className="px-2 py-1.5">{r.flag}</td>
                <td className="px-2 py-1.5">{r.chrom}</td>
                <td className="px-3 py-1.5">{r.pos_1based.toLocaleString()}</td>
                <td className="px-2 py-1.5">{r.mapq}</td>
                <td className="px-2 py-1.5 text-tealAccent-600 dark:text-tealAccent-400">{r.cigar}</td>
                <td className="px-2 py-1.5">{r.strand}</td>
                <td className="px-2 py-1.5">{r.mean_qual}</td>
                <td className="px-3 py-1.5 text-slate-600 dark:text-slate-300 max-w-xs truncate">
                  {r.seq}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

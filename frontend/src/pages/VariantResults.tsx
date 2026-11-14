import React, { useEffect, useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import {
  ListFilter,
  Search,
  ArrowUpDown,
  Eye,
  Sparkles,
  ShieldAlert,
  Percent,
  CheckCircle2,
  XCircle,
} from 'lucide-react';
import { Card } from '../components/Card';
import { Badge } from '../components/Badge';
import { Button } from '../components/Button';
import { LoadingIndicator } from '../components/LoadingIndicator';
import { EmptyState } from '../components/EmptyState';
import { api } from '../services/api';
import { VariantResult, AnalysisJob } from '../types';

export const VariantResults: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialJobId = searchParams.get('jobId') || '';

  const [jobs, setJobs] = useState<AnalysisJob[]>([]);
  const [selectedJobId, setSelectedJobId] = useState<string>(initialJobId);
  const [variants, setVariants] = useState<VariantResult[]>([]);
  const [loading, setLoading] = useState(false);

  // Filters
  const [chromFilter, setChromFilter] = useState('');
  const [callOnly, setCallOnly] = useState(false);
  const [lowVafOnly, setLowVafOnly] = useState(false);
  const [minVaf, setMinVaf] = useState<number | undefined>();
  const [maxVaf, setMaxVaf] = useState<number | undefined>();

  useEffect(() => {
    api.listAnalyses().then((res) => {
      setJobs(res.jobs);
      if (!selectedJobId && res.jobs.length > 0) {
        setSelectedJobId(res.jobs[0].id);
      }
    });
  }, []);

  useEffect(() => {
    if (!selectedJobId) return;

    setLoading(true);
    api.getVariants(selectedJobId, {
      chrom: chromFilter || undefined,
      is_variant_call: callOnly ? true : undefined,
      is_low_vaf: lowVafOnly ? true : undefined,
      min_vaf: minVaf,
      max_vaf: maxVaf,
      limit: 100,
    })
      .then((res) => setVariants(res.items))
      .catch((err) => console.error(err))
      .finally(() => setLoading(false));

    setSearchParams({ jobId: selectedJobId });
  }, [selectedJobId, chromFilter, callOnly, lowVafOnly, minVaf, maxVaf]);

  return (
    <div className="space-y-6">
      {/* Header and Job Selector */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Variant Results</h1>
          <p className="text-sm text-slate-500 mt-1">
            Review candidate somatic variants, observed VAF, neural network scores, and ClinVar flags.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <label className="text-xs font-semibold text-slate-600">Active Job:</label>
          <select
            value={selectedJobId}
            onChange={(e) => setSelectedJobId(e.target.value)}
            className="text-xs font-mono rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-800 focus:outline-none focus:ring-2 focus:ring-clinical-500"
          >
            {jobs.map((j) => (
              <option key={j.id} value={j.id}>
                {j.id.slice(0, 8)}... ({j.status} - {new Date(j.created_at).toLocaleDateString()})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Clinical Disclaimer */}
      <div className="p-3.5 bg-amber-50/70 border border-amber-200 rounded-xl text-xs text-amber-800 flex items-start gap-2.5">
        <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
        <div>
          <strong>Research Evidence Notice:</strong> Neural network probabilities reflect local pileup pattern and sequence context match scores. A score above the calibrated threshold (0.4485) indicates somatic evidence requiring review of read pileups, alignment quality, and clinical context.
        </div>
      </div>

      <Card>
        {/* Filter controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 mb-4 border-b border-slate-100">
          <div className="flex flex-wrap items-center gap-3">
            <div>
              <input
                type="text"
                placeholder="Filter Chromosome (e.g. chr21)..."
                value={chromFilter}
                onChange={(e) => setChromFilter(e.target.value)}
                className="text-xs px-3 py-1.5 rounded-lg border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-clinical-500"
              />
            </div>

            <label className="flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={callOnly}
                onChange={(e) => setCallOnly(e.target.checked)}
                className="rounded text-clinical-600 focus:ring-clinical-500"
              />
              <span>Variant Calls Only</span>
            </label>

            <label className="flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={lowVafOnly}
                onChange={(e) => setLowVafOnly(e.target.checked)}
                className="rounded text-amber-600 focus:ring-amber-500"
              />
              <span className="text-amber-700 font-medium">Low-VAF Loci (&lt;5%)</span>
            </label>
          </div>

          <div className="text-xs text-slate-500">
            Showing <strong>{variants.length}</strong> candidate sites
          </div>
        </div>

        {/* Results Table */}
        {loading ? (
          <LoadingIndicator message="Fetching variant results..." />
        ) : variants.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 font-medium bg-slate-50/50">
                  <th className="py-2.5 px-3">Locus</th>
                  <th className="py-2.5 px-3">Allele</th>
                  <th className="py-2.5 px-3">Depth</th>
                  <th className="py-2.5 px-3">Alt Reads</th>
                  <th className="py-2.5 px-3">Observed VAF</th>
                  <th className="py-2.5 px-3">Model Score</th>
                  <th className="py-2.5 px-3">Call</th>
                  <th className="py-2.5 px-3">Threshold</th>
                  <th className="py-2.5 px-3">Annotation</th>
                  <th className="py-2.5 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {variants.map((v) => {
                  const vafPct = (v.vaf * 100).toFixed(1);
                  return (
                    <tr key={v.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-3 font-mono font-medium text-slate-900">
                        {v.chrom}:{v.pos_1based}
                      </td>
                      <td className="py-3 px-3">
                        <span className="font-mono bg-slate-100 text-slate-800 px-2 py-0.5 rounded border border-slate-200">
                          {v.ref} &rarr; {v.alt}
                        </span>
                      </td>
                      <td className="py-3 px-3 font-mono text-slate-600">
                        {v.depth}x
                      </td>
                      <td className="py-3 px-3 font-mono text-slate-600">
                        {v.alt_count}
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`font-mono font-semibold ${
                            v.is_low_vaf ? 'text-rose-600' : 'text-slate-800'
                          }`}
                        >
                          {vafPct}%
                        </span>
                        {v.is_low_vaf && (
                          <Badge variant="danger" size="sm" className="ml-1.5">
                            &lt;5%
                          </Badge>
                        )}
                      </td>
                      <td className="py-3 px-3 font-mono font-bold text-slate-900">
                        {v.probability.toFixed(4)}
                      </td>
                      <td className="py-3 px-3">
                        {v.is_variant_call ? (
                          <Badge variant="primary" size="sm">
                            CALL
                          </Badge>
                        ) : (
                          <Badge variant="neutral" size="sm">
                            NON-VARIANT
                          </Badge>
                        )}
                      </td>
                      <td className="py-3 px-3 font-mono text-slate-400">
                        {v.decision_threshold.toFixed(4)}
                      </td>
                      <td className="py-3 px-3">
                        {v.annotation_status === 'flagged' ? (
                          <Badge variant="warning" size="sm">
                            ClinVar Flag
                          </Badge>
                        ) : (
                          <Badge variant="neutral" size="sm">
                            Clear
                          </Badge>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <Link to={`/variants/${v.id}?jobId=${selectedJobId}&key=${encodeURIComponent(v.variant_key)}`}>
                            <Button variant="outline" size="sm" icon={<Eye className="w-3.5 h-3.5" />}>
                              Evidence
                            </Button>
                          </Link>
                          <Link to={`/explainability?jobId=${selectedJobId}&key=${encodeURIComponent(v.variant_key)}`}>
                            <Button variant="ghost" size="sm" icon={<Sparkles className="w-3.5 h-3.5 text-clinical-600" />}>
                              Grad-CAM
                            </Button>
                          </Link>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            icon={<ListFilter className="w-6 h-6 text-slate-400" />}
            title="No Variants Found"
            description="No variants matched the selected filters for this analysis job."
          />
        )}
      </Card>
    </div>
  );
};

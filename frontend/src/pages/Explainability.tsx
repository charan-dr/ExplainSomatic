import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Sparkles,
  Info,
  ShieldAlert,
  Layers,
  ArrowUpDown,
  Dna,
} from 'lucide-react';
import { Card } from '../components/Card';
import { Badge } from '../components/Badge';
import { PileupHeatmap } from '../components/PileupHeatmap';
import { ContextAttentionPlot } from '../components/ContextAttentionPlot';
import { LoadingIndicator } from '../components/LoadingIndicator';
import { EmptyState } from '../components/EmptyState';
import { api } from '../services/api';
import { VariantResult, AnalysisJob } from '../types';

export const Explainability: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialJobId = searchParams.get('jobId') || '';
  const initialKey = searchParams.get('key') || '';

  const [jobs, setJobs] = useState<AnalysisJob[]>([]);
  const [selectedJobId, setSelectedJobId] = useState<string>(initialJobId);
  const [variants, setVariants] = useState<VariantResult[]>([]);
  const [selectedKey, setSelectedKey] = useState<string>(initialKey);
  const [activeVariant, setActiveVariant] = useState<VariantResult | null>(null);
  const [loading, setLoading] = useState(false);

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
    api.getVariants(selectedJobId, { limit: 50 })
      .then((res) => {
        setVariants(res.items);
        if (res.items.length > 0) {
          const matched = initialKey
            ? res.items.find((v) => v.variant_key === initialKey) || res.items[0]
            : res.items[0];
          setSelectedKey(matched.variant_key);
        }
      })
      .catch((err) => console.error(err))
      .finally(() => setLoading(false));
  }, [selectedJobId]);

  useEffect(() => {
    if (!selectedJobId || !selectedKey) return;

    setSearchParams({ jobId: selectedJobId, key: selectedKey });
    api.getVariantDetail(selectedJobId, selectedKey)
      .then(setActiveVariant)
      .catch((err) => console.error(err));
  }, [selectedJobId, selectedKey]);

  const heatmap = activeVariant?.explanation?.data?.pileup_heatmap || [];
  const attention = activeVariant?.explanation?.data?.context_attention || [];
  const topReads = activeVariant?.explanation?.top_reads || [];
  const topOffsets = activeVariant?.explanation?.top_context_offsets || [];

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight flex items-center gap-2">
            <Sparkles className="w-6 h-6 text-clinical-600" />
            Model Explainability Studio
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Dual-stream feature attribution: Grad-CAM over Stream A pileup alignment and cross-attention over Stream B sequence context.
          </p>
        </div>

        {/* Locus selector */}
        <div className="flex items-center gap-2">
          <label className="text-xs font-semibold text-slate-600">Variant:</label>
          <select
            value={selectedKey}
            onChange={(e) => setSelectedKey(e.target.value)}
            className="text-xs font-mono rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-800 focus:outline-none focus:ring-2 focus:ring-clinical-500"
          >
            {variants.map((v) => (
              <option key={v.id} value={v.variant_key}>
                {v.variant_key} ({v.is_variant_call ? 'CALL' : 'NON-VAR'}, VAF: {(v.vaf * 100).toFixed(1)}%)
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Scientific Caveat Banner */}
      <div className="p-4 bg-slate-100 border border-slate-200 rounded-xl text-xs text-slate-700 space-y-1.5">
        <div className="flex items-center gap-2 font-bold text-slate-900">
          <Info className="w-4 h-4 text-clinical-600" />
          Bioinformatics Attribution Methodology Notice
        </div>
        <p className="text-slate-600">
          Grad-CAM highlights regions in the alignment grid where convolutional feature gradients were largest. While correlated with mismatch evidence, gradient attribution does not prove biological causality. Furthermore, Stream B attention indicates relative positional weighting in the &plusmn;150bp sequence window, not per-base biochemical binding energy.
        </p>
      </div>

      {loading ? (
        <LoadingIndicator message="Synthesizing explainability heatmaps..." />
      ) : activeVariant ? (
        <div className="space-y-6">
          {/* Active Variant Summary */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <Card className="p-4!">
              <span className="text-xs font-medium text-slate-500">Selected Candidate</span>
              <div className="text-base font-bold font-mono text-slate-900 mt-1">
                {activeVariant.variant_key}
              </div>
              <span className="text-[11px] text-slate-400 mt-0.5 block">Locus coordinate</span>
            </Card>

            <Card className="p-4!">
              <span className="text-xs font-medium text-slate-500">Classification</span>
              <div className="mt-1">
                {activeVariant.is_variant_call ? (
                  <Badge variant="primary" size="md">CALL (Positive)</Badge>
                ) : (
                  <Badge variant="neutral" size="md">NON-VARIANT</Badge>
                )}
              </div>
              <span className="text-[11px] text-slate-400 mt-0.5 block">
                Cutoff: {activeVariant.decision_threshold.toFixed(4)}
              </span>
            </Card>

            <Card className="p-4!">
              <span className="text-xs font-medium text-slate-500">Model Score (Probability)</span>
              <div className="text-base font-bold font-mono text-clinical-600 mt-1">
                {activeVariant.probability.toFixed(4)}
              </div>
              <span className="text-[11px] text-slate-400 mt-0.5 block">Sigmoid-transformed logit</span>
            </Card>

            <Card className="p-4!">
              <span className="text-xs font-medium text-slate-500">Observed VAF</span>
              <div className="text-base font-bold font-mono text-slate-900 mt-1">
                {(activeVariant.vaf * 100).toFixed(1)}% ({activeVariant.alt_count}/{activeVariant.depth} reads)
              </div>
              <span className="text-[11px] text-slate-400 mt-0.5 block">
                {activeVariant.is_low_vaf ? 'Sub-5% VAF candidate' : 'Standard VAF tier'}
              </span>
            </Card>
          </div>

          {/* Grad-CAM Pileup Heatmap */}
          <PileupHeatmap
            heatmap={heatmap}
            topReads={topReads}
            title={`Stream A: Grad-CAM Pileup Evidence (${activeVariant.variant_key})`}
          />

          {/* Top Reads Evidence Table */}
          {topReads.length > 0 && (
            <Card title="Top Attributed Reads" subtitle="Individual reads driving the neural network decision">
              <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
                {topReads.map(([readIdx, score], rank) => (
                  <div key={rank} className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                    <div className="flex items-center justify-between text-xs font-semibold mb-1">
                      <span className="text-slate-800">Rank #{rank + 1}</span>
                      <span className="font-mono text-amber-600">Score: {score.toFixed(3)}</span>
                    </div>
                    <div className="text-xs font-mono text-slate-600">Read #{readIdx}</div>
                  </div>
                ))}
              </div>
            </Card>
          )}

          {/* Sequence Context Attention Plot */}
          <ContextAttentionPlot
            attention={attention}
            topOffsets={topOffsets}
          />
        </div>
      ) : (
        <EmptyState
          icon={<Sparkles className="w-6 h-6 text-slate-400" />}
          title="No Variants Available"
          description="Select an analysis job that contains processed candidate variants."
        />
      )}
    </div>
  );
};

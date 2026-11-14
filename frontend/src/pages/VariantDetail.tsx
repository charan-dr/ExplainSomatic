import React, { useEffect, useState } from 'react';
import { useParams, useSearchParams, Link } from 'react-router-dom';
import {
  ArrowLeft,
  Dna,
  ShieldCheck,
  Tag,
  Sparkles,
  ExternalLink,
  Layers,
  FileText,
} from 'lucide-react';
import { Card } from '../components/Card';
import { Badge } from '../components/Badge';
import { Button } from '../components/Button';
import { LoadingIndicator } from '../components/LoadingIndicator';
import { PileupHeatmap } from '../components/PileupHeatmap';
import { ContextAttentionPlot } from '../components/ContextAttentionPlot';
import { api } from '../services/api';
import { VariantResult } from '../types';

export const VariantDetail: React.FC = () => {
  const [searchParams] = useSearchParams();
  const jobId = searchParams.get('jobId') || '';
  const variantKey = searchParams.get('key') || '';

  const [variant, setVariant] = useState<VariantResult | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!jobId || !variantKey) return;

    setLoading(true);
    api.getVariantDetail(jobId, variantKey)
      .then(setVariant)
      .catch((err) => console.error(err))
      .finally(() => setLoading(false));
  }, [jobId, variantKey]);

  if (loading) {
    return <LoadingIndicator message="Loading variant evidence details..." />;
  }

  if (!variant) {
    return (
      <div className="text-center p-12">
        <h3 className="text-lg font-bold text-slate-800">Variant Not Found</h3>
        <p className="text-xs text-slate-500 mt-1">Locus {variantKey} could not be loaded.</p>
        <Link to={`/results?jobId=${jobId}`} className="mt-4 inline-block">
          <Button variant="outline" size="sm" icon={<ArrowLeft className="w-4 h-4" />}>
            Back to Results
          </Button>
        </Link>
      </div>
    );
  }

  const vafPct = (variant.vaf * 100).toFixed(2);
  const heatmapData = variant.explanation?.data?.pileup_heatmap || [];
  const attentionData = variant.explanation?.data?.context_attention || [];

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      {/* Back button and headline */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <Link
            to={`/results?jobId=${jobId}`}
            className="text-xs font-semibold text-clinical-600 hover:text-clinical-700 flex items-center gap-1 mb-2"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Back to Variant Results
          </Link>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold font-mono text-slate-900 tracking-tight">
              {variant.variant_key}
            </h1>
            {variant.is_variant_call ? (
              <Badge variant="primary">VARIANT CALL</Badge>
            ) : (
              <Badge variant="neutral">NON-VARIANT</Badge>
            )}
            {variant.is_low_vaf && (
              <Badge variant="danger">LOW VAF (&lt;5%)</Badge>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Link to={`/explainability?jobId=${jobId}&key=${encodeURIComponent(variant.variant_key)}`}>
            <Button variant="outline" size="sm" icon={<Sparkles className="w-4 h-4 text-clinical-600" />}>
              Full Explainability
            </Button>
          </Link>
          <Link to={`/reports?jobId=${jobId}`}>
            <Button variant="ghost" size="sm" icon={<FileText className="w-4 h-4" />}>
              Report
            </Button>
          </Link>
        </div>
      </div>

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card className="p-4!">
          <span className="text-xs font-medium text-slate-500">Genomic Locus</span>
          <div className="text-lg font-bold font-mono text-slate-900 mt-1">
            {variant.chrom}:{variant.pos_1based}
          </div>
          <span className="text-[11px] text-slate-400 mt-0.5 block">Coordinate: 1-based</span>
        </Card>

        <Card className="p-4!">
          <span className="text-xs font-medium text-slate-500">Allele Substitution</span>
          <div className="text-lg font-bold font-mono text-slate-900 mt-1">
            {variant.ref} &rarr; {variant.alt}
          </div>
          <span className="text-[11px] text-slate-400 mt-0.5 block">
            {variant.is_multiallelic ? 'Multiallelic flagged' : 'Single alt allele'}
          </span>
        </Card>

        <Card className="p-4!">
          <span className="text-xs font-medium text-slate-500">Read Depth & VAF</span>
          <div className="text-lg font-bold font-mono text-slate-900 mt-1">
            {variant.alt_count} / {variant.depth} ({vafPct}%)
          </div>
          <span className="text-[11px] text-slate-400 mt-0.5 block">Observed in pileup alignment</span>
        </Card>

        <Card className="p-4!">
          <span className="text-xs font-medium text-slate-500">Model Probability</span>
          <div className="text-lg font-bold font-mono text-clinical-600 mt-1">
            {variant.probability.toFixed(4)}
          </div>
          <span className="text-[11px] text-slate-500 mt-0.5 block">
            Threshold: {variant.decision_threshold.toFixed(4)}
          </span>
        </Card>
      </div>

      {/* Explainability Section */}
      <div className="space-y-4">
        <div className="flex items-center gap-2">
          <Sparkles className="w-5 h-5 text-clinical-600" />
          <h2 className="text-lg font-bold text-slate-900">Neural Network Explainability Artifacts</h2>
        </div>

        {heatmapData.length > 0 && (
          <PileupHeatmap
            heatmap={heatmapData}
            topReads={variant.explanation?.top_reads}
            title={`Grad-CAM Pileup Attribution for ${variant.variant_key}`}
          />
        )}

        {attentionData.length > 0 && (
          <ContextAttentionPlot
            attention={attentionData}
            topOffsets={variant.explanation?.top_context_offsets}
          />
        )}
      </div>

      {/* Annotation Section */}
      <Card title="Clinical & External Variant Annotation" subtitle="NCBI ClinVar, COSMIC, and OncoKB records">
        {variant.annotation?.sources && variant.annotation.sources.length > 0 ? (
          <div className="space-y-3">
            {variant.annotation.sources.map((src, i) => (
              <div
                key={i}
                className={`p-4 rounded-xl border ${
                  src.found
                    ? 'bg-amber-50/50 border-amber-200'
                    : 'bg-slate-50 border-slate-200'
                }`}
              >
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-bold text-slate-900 flex items-center gap-2">
                    <Tag className="w-3.5 h-3.5 text-slate-400" />
                    {src.source}
                  </span>
                  {src.found ? (
                    <Badge variant="warning" size="sm">Record Found</Badge>
                  ) : (
                    <Badge variant="neutral" size="sm">No Match / Stub</Badge>
                  )}
                </div>
                <p className="text-xs text-slate-700 font-medium">{src.summary}</p>
                {src.error && (
                  <p className="text-[11px] text-slate-400 mt-1 italic">{src.error}</p>
                )}
              </div>
            ))}
          </div>
        ) : (
          <div className="text-xs text-slate-400 italic">No external annotations retrieved.</div>
        )}
      </Card>
    </div>
  );
};

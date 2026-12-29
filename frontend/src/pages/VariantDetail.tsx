import React, { useEffect, useState } from 'react';
import { useParams, useSearchParams, Link } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import { ArrowLeft, AlertCircle, ShieldAlert, CheckCircle2, Filter } from 'lucide-react';
import { Card } from '../components/Card';
import { Badge } from '../components/Badge';
import { PileupHeatmap } from '../components/PileupHeatmap';
import { ContextAttentionPlot } from '../components/ContextAttentionPlot';
import { GenomicModelVisualizer } from '../components/GenomicModelVisualizer';
import { PageTransition, SkeletonBlock } from '../components/MotionPrimitives';
import { api } from '../services/api';
import { VariantResult } from '../types';

const ConfidenceGauge: React.FC<{ probability: number; threshold: number }> = ({
  probability,
  threshold,
}) => {
  const prefersReduced = useReducedMotion();
  const radius = 52;
  const circumference = Math.PI * radius;
  const pct = Math.max(0, Math.min(1, probability));
  const strokeDashoffset = circumference * (1 - pct);
  const isPositive = probability >= threshold;

  const theta = Math.PI * (1 - threshold);
  const cx = 70;
  const cy = 66;
  const tx1 = cx + (radius - 8) * Math.cos(theta);
  const ty1 = cy - (radius - 8) * Math.sin(theta);
  const tx2 = cx + (radius + 8) * Math.cos(theta);
  const ty2 = cy - (radius + 8) * Math.sin(theta);

  return (
    <div className="flex flex-col items-center">
      <svg viewBox="0 0 140 82" className="w-44 h-28 overflow-visible" aria-label="Somatic confidence gauge">
        <path
          d={`M ${cx - radius} ${cy} A ${radius} ${radius} 0 0 1 ${cx + radius} ${cy}`}
          fill="none"
          stroke="currentColor"
          strokeWidth={10}
          strokeLinecap="round"
          className="text-slate-200 dark:text-slate-800"
        />
        <motion.path
          d={`M ${cx - radius} ${cy} A ${radius} ${radius} 0 0 1 ${cx + radius} ${cy}`}
          fill="none"
          stroke={isPositive ? '#10b981' : '#f59e0b'}
          strokeWidth={10}
          strokeLinecap="round"
          strokeDasharray={circumference}
          initial={prefersReduced ? { strokeDashoffset } : { strokeDashoffset: circumference }}
          animate={{ strokeDashoffset }}
          transition={{ duration: prefersReduced ? 0 : 0.85, ease: [0.22, 1, 0.36, 1] }}
        />
        <line
          x1={tx1}
          y1={ty1}
          x2={tx2}
          y2={ty2}
          stroke="#e11d48"
          strokeWidth={2.5}
          strokeLinecap="round"
        />
        <text
          x={cx}
          y={cy - 10}
          textAnchor="middle"
          className="fill-slate-900 dark:fill-white font-mono text-lg font-bold"
        >
          {(probability * 100).toFixed(1)}%
        </text>
        <text
          x={cx}
          y={cy + 6}
          textAnchor="middle"
          className="fill-slate-500 dark:fill-slate-400 font-mono text-[9px]"
        >
          Cutoff {(threshold * 100).toFixed(1)}%
        </text>
      </svg>
    </div>
  );
};

export const VariantDetail: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const jobIdParam = searchParams.get('jobId');
  const keyParam = searchParams.get('key');

  const [loading, setLoading] = useState(true);
  const [variant, setVariant] = useState<VariantResult | null>(null);
  const [gnomadInfo, setGnomadInfo] = useState<any>(null);
  const [bamReadsData, setBamReadsData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    let active = true;

    const resolveAndLoad = async () => {
      setLoading(true);
      setError(null);
      try {
        let targetJobId = jobIdParam;
        if (!targetJobId) {
          const dash = await api.getDashboard();
          targetJobId = dash?.recent_jobs?.[0]?.id || null;
        }
        if (!targetJobId) {
          throw new Error('No analysis job found');
        }

        let targetKey = keyParam;
        if (!targetKey) {
          if (/^\d+$/.test(id)) {
            const listRes = await api.getVariants(targetJobId, { limit: 500 });
            const matched = listRes?.items?.find((v) => v.id === Number(id));
            targetKey = matched?.variant_key || id;
          } else {
            targetKey = decodeURIComponent(id);
          }
        }

        const res = await api.getVariantDetail(targetJobId, targetKey);
        if (!active) return;
        setVariant(res);
        setLoading(false);

        if (res?.chrom && res?.pos_1based && res?.ref && res?.alt) {
          api
            .filterGnomad({
              chrom: res.chrom,
              pos: res.pos_1based,
              ref: res.ref,
              alt: res.alt,
              threshold: 0.001,
            })
            .then((gRes) => {
              if (active) setGnomadInfo(gRes);
            })
            .catch(() => {});

          api
            .getJobLocusBamReads(targetJobId, {
              chrom: res.chrom,
              pos_1based: res.pos_1based,
              ref: res.ref,
            })
            .then((bRes) => {
              if (active) setBamReadsData(bRes);
            })
            .catch(() => {});
        }
      } catch (err: any) {
        if (!active) return;
        setError(err?.response?.data?.error || err?.message || 'Failed to load variant details');
        setLoading(false);
      }
    };

    resolveAndLoad();
    return () => {
      active = false;
    };
  }, [id, jobIdParam, keyParam]);

  if (loading) {
    return (
      <PageTransition className="space-y-6">
        <SkeletonBlock className="h-28 w-full" />
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          <SkeletonBlock className="h-96 xl:col-span-7" />
          <SkeletonBlock className="h-96 xl:col-span-5" />
        </div>
      </PageTransition>
    );
  }

  if (error || !variant) {
    return (
      <div className="p-8 text-center glass-card rounded-xl">
        <AlertCircle className="w-8 h-8 text-rose-500 mx-auto mb-2" />
        <p className="text-sm text-rose-700 dark:text-rose-300 font-medium">
          {error || 'Variant not found'}
        </p>
        <Link
          to="/results"
          className="mt-4 inline-block text-xs text-clinical-600 dark:text-clinical-400 font-semibold hover:underline"
        >
          Return to Results
        </Link>
      </div>
    );
  }

  const heatmapData = variant.explanation?.data?.pileup_heatmap || [];
  const attentionData = variant.explanation?.data?.context_attention || [];
  const sources = variant.annotation?.sources || [];
  const clinvarSource = sources.find((s) => (s.source || '').toLowerCase().includes('clinvar'));

  const isCall = Boolean(variant.is_variant_call);
  const isTp = variant.truth_label === 1 && isCall;
  const isFn = variant.truth_label === 1 && !isCall;
  const isFp = variant.truth_label === 0 && isCall;

  return (
    <PageTransition className="space-y-6">
      {/* Header Navigation */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Link
            to={`/results${jobIdParam ? `?jobId=${jobIdParam}` : ''}`}
            className="p-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            aria-label="Back to Variant Results"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold font-mono text-slate-900 dark:text-white tracking-tight">
                {variant.variant_key}
              </h1>
              <Badge variant={isCall ? 'success' : 'neutral'}>
                {isCall ? 'Somatic Call' : 'Non-Variant'}
              </Badge>
              {Boolean(variant.is_low_vaf) && <Badge variant="warning">Low-VAF (&lt;5%)</Badge>}
              {isTp && <Badge variant="success">Truth TP</Badge>}
              {isFp && <Badge variant="danger">Truth FP</Badge>}
              {isFn && <Badge variant="warning">Truth FN</Badge>}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              GRCh38 Locus: {variant.chrom}:{variant.pos_1based} ({variant.ref} &rarr; {variant.alt}) &bull;{' '}
              Analysis Job <code className="font-mono">{variant.job_id}</code>
            </p>
          </div>
        </div>
        <span className="text-[11px] font-medium px-2.5 py-1 rounded-full bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/80 self-start sm:self-center">
          Research Use Only
        </span>
      </div>

      {/* Top Evidence Metrics Strip + Confidence Gauge */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <Card className="p-4! lg:col-span-3 flex items-center justify-center">
          <div className="text-center">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Model Confidence Gauge
            </span>
            <ConfidenceGauge
              probability={variant.probability}
              threshold={variant.decision_threshold}
            />
          </div>
        </Card>

        <div className="lg:col-span-9 grid grid-cols-2 sm:grid-cols-4 gap-4">
          <Card className="p-4!">
            <span className="text-xs text-slate-500 dark:text-slate-400 font-medium">
              Observed VAF
            </span>
            <div className="text-2xl font-bold font-mono text-clinical-600 dark:text-clinical-400 mt-1">
              {(variant.vaf * 100).toFixed(2)}%
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              {variant.alt_count} / {variant.depth} reads
            </span>
          </Card>

          <Card className="p-4!">
            <span className="text-xs text-slate-500 dark:text-slate-400 font-medium">
              Read Depth
            </span>
            <div className="text-2xl font-bold font-mono text-slate-900 dark:text-white mt-1">
              {variant.depth}x
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              {variant.is_multiallelic ? 'Multi-allelic site' : 'Biallelic locus'}
            </span>
          </Card>

          <Card className="p-4!">
            <span className="text-xs text-slate-500 dark:text-slate-400 font-medium">
              Truth Label (SEQC2)
            </span>
            <div className="text-2xl font-bold font-mono text-slate-900 dark:text-white mt-1">
              {variant.truth_label === 1 ? 'Positive' : variant.truth_label === 0 ? 'Negative' : 'Unlabeled'}
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              High-confidence chr21 truth
            </span>
          </Card>

          <Card className="p-4!">
            <span className="text-xs text-slate-500 dark:text-slate-400 font-medium flex items-center gap-1">
              <Filter className="w-3.5 h-3.5 text-tealAccent-600 dark:text-tealAccent-400" />
              gnomAD v4 (SAS)
            </span>
            <div className="text-sm font-bold font-mono text-slate-900 dark:text-white mt-2">
              {gnomadInfo?.af_sas !== null && gnomadInfo?.af_sas !== undefined
                ? gnomadInfo.af_sas < 0.0001
                  ? gnomadInfo.af_sas.toExponential(2)
                  : gnomadInfo.af_sas.toFixed(5)
                : 'not found / unavailable'}
            </div>
            <div className="mt-1">
              <Badge
                variant={
                  gnomadInfo?.filter_status === 'Flagged germline'
                    ? 'danger'
                    : gnomadInfo?.filter_status === 'Kept'
                    ? 'success'
                    : 'neutral'
                }
                size="sm"
              >
                {gnomadInfo?.filter_status || 'Loading...'}
              </Badge>
            </div>
          </Card>
        </div>
      </div>

      {/* Animated Genomic Sequence & How the Model Sees Alt Count */}
      <GenomicModelVisualizer
        variantKey={variant.variant_key}
        chrom={variant.chrom}
        pos1Based={variant.pos_1based}
        refBase={variant.ref}
        altBase={variant.alt}
        depth={variant.depth}
        altCount={variant.alt_count}
        vaf={variant.vaf}
        probability={variant.probability}
        threshold={variant.decision_threshold}
        isCall={isCall}
        bamReadsData={bamReadsData}
      />

      {/* Side-by-Side "Evidence" Layout */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left Evidence Column: Stream A Grad-CAM Pileup Matrix */}
        <div className="xl:col-span-7 space-y-6">
          {heatmapData.length > 0 && (
            <PileupHeatmap
              heatmap={heatmapData}
              topReads={variant.explanation?.top_reads}
              title={`Stream A Evidence — Grad-CAM Pileup (${variant.variant_key})`}
            />
          )}
        </div>

        {/* Right Evidence Column: Stream B Attention Profile + Genomic Annotations */}
        <div className="xl:col-span-5 space-y-6">
          {attentionData.length > 0 && (
            <ContextAttentionPlot
              attention={attentionData}
              topOffsets={variant.explanation?.top_context_offsets}
            />
          )}

          {/* External Annotations Summary */}
          <Card
            title="Clinical &amp; Population Annotations"
            subtitle={`Lookup status: ${variant.annotation_status || 'resolved'}`}
          >
            <div className="space-y-3 text-xs">
              <div className="p-3.5 glass-subtle rounded-xl">
                <div className="flex items-center justify-between font-bold text-slate-900 dark:text-slate-100 mb-2">
                  <span>gnomAD v4 (GRCh38)</span>
                  <Badge
                    variant={
                      gnomadInfo?.filter_status === 'Flagged germline'
                        ? 'danger'
                        : gnomadInfo?.filter_status === 'Kept'
                        ? 'success'
                        : 'neutral'
                    }
                    size="sm"
                  >
                    {gnomadInfo?.filter_status || 'not found / unavailable'}
                  </Badge>
                </div>
                <div className="space-y-1 text-slate-600 dark:text-slate-300 font-mono text-[11px]">
                  <div>
                    AF (SAS):{' '}
                    <strong>
                      {gnomadInfo?.af_sas !== null && gnomadInfo?.af_sas !== undefined
                        ? gnomadInfo.af_sas
                        : 'not found / unavailable'}
                    </strong>
                  </div>
                  <div>
                    AF (Global):{' '}
                    <strong>
                      {gnomadInfo?.af_global !== null && gnomadInfo?.af_global !== undefined
                        ? gnomadInfo.af_global
                        : 'not found / unavailable'}
                    </strong>
                  </div>
                  {gnomadInfo?.rsid && (
                    <div>
                      rsID: <strong>{gnomadInfo.rsid}</strong>
                    </div>
                  )}
                </div>
              </div>

              <div className="p-3.5 glass-subtle rounded-xl">
                <div className="flex items-center justify-between font-bold text-slate-900 dark:text-slate-100 mb-1.5">
                  <span>NCBI ClinVar</span>
                  <Badge
                    variant={clinvarSource?.found ? 'success' : 'neutral'}
                    size="sm"
                  >
                    {clinvarSource?.found ? 'Verified' : 'Not Retrieved'}
                  </Badge>
                </div>
                {clinvarSource?.found ? (
                  <div className="space-y-1 text-slate-600 dark:text-slate-300">
                    <div>
                      <strong>Summary:</strong>{' '}
                      {clinvarSource.summary || 'Matched ClinVar record'}
                    </div>
                  </div>
                ) : (
                  <p className="text-slate-500 dark:text-slate-400">
                    {clinvarSource?.error ||
                      clinvarSource?.summary ||
                      'ClinVar lookup not executed or no exact match retrieved.'}
                  </p>
                )}
              </div>

              <div className="p-3.5 glass-subtle rounded-xl">
                <div className="flex items-center justify-between font-bold text-slate-900 dark:text-slate-100 mb-1">
                  <span>COSMIC &amp; OncoKB</span>
                  <Badge variant="neutral" size="sm">
                    Licensed / Token Required
                  </Badge>
                </div>
                <p className="text-slate-500 dark:text-slate-400">
                  Configured API credentials required for licensed oncology annotation (no synthetic clinical assertions generated).
                </p>
              </div>
            </div>
          </Card>

          <div className="p-4 glass-subtle rounded-xl text-xs text-slate-600 dark:text-slate-400 flex items-start gap-2.5">
            {heatmapData.length > 0 ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            ) : (
              <ShieldAlert className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
            )}
            <span>
              <strong>Explanation Provenance:</strong>{' '}
              {heatmapData.length > 0
                ? 'Generated from real SEQC2 chr21 BAM pileup + GRCh38 FASTA tensors using Grad-CAM and Transformer cross-attention on best.pt.'
                : 'Explanation tensors not stored for this variant.'}
            </span>
          </div>
        </div>
      </div>
    </PageTransition>
  );
};

import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowUpDown,
  Database,
  Download,
  ExternalLink,
  Eye,
  Filter,
  Search,
  Sparkles,
  Tag,
  WifiOff,
  X,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  ReferenceLine,
  Legend,
} from 'recharts';
import { Card } from '../components/Card';
import { Badge } from '../components/Badge';
import { Button } from '../components/Button';
import { LoadingIndicator } from '../components/LoadingIndicator';
import { EmptyState } from '../components/EmptyState';
import { InfoTooltip } from '../components/InfoTooltip';
import { PileupHeatmap } from '../components/PileupHeatmap';
import { ContextAttentionPlot } from '../components/ContextAttentionPlot';
import { GenomicModelVisualizer } from '../components/GenomicModelVisualizer';
import { AnimatedCounter, PageTransition } from '../components/MotionPrimitives';
import { api } from '../services/api';
import { AnalysisJob, SystemStatus, TruthMetrics, VariantResult } from '../types';

const DEFAULT_JOB_ID = 'seqc2-hcc1395-chr21-test200';
const DEFAULT_DATASET_LABEL = 'SEQC2 HCC1395 chr21 evaluation (200 candidates)';

type ResultsTab = 'variants' | 'explainability' | 'annotation' | 'population';
type SortField = 'pos_1based' | 'depth' | 'vaf' | 'probability';

const THRESHOLD_PRESETS = [
  { label: '0.0001', value: 0.0001 },
  { label: '0.001', value: 0.001 },
  { label: '0.005', value: 0.005 },
  { label: '0.01', value: 0.01 },
  { label: '0.05', value: 0.05 },
];

const formatAF = (af: number | null | undefined): string => {
  if (af === null || af === undefined) return 'not found / unavailable';
  if (af === 0) return '0.00000';
  if (af < 0.0001) return af.toExponential(2);
  return af.toFixed(5);
};

export const VariantResults: React.FC = () => {
  const prefersReduced = useReducedMotion();
  const [searchParams, setSearchParams] = useSearchParams();

  const urlTab = (searchParams.get('tab') as ResultsTab) || 'variants';
  const activeTab: ResultsTab = ['variants', 'explainability', 'annotation', 'population'].includes(urlTab)
    ? urlTab
    : 'variants';
  const urlJobId = searchParams.get('jobId') || DEFAULT_JOB_ID;
  const urlKey = searchParams.get('key') || '';

  const [jobs, setJobs] = useState<AnalysisJob[]>([]);
  const [selectedJobId, setSelectedJobId] = useState<string>(urlJobId);
  const [sysStatus, setSysStatus] = useState<SystemStatus | null>(null);

  // Core variants state
  const [allVariants, setAllVariants] = useState<VariantResult[]>([]);
  const [truthMetrics, setTruthMetrics] = useState<TruthMetrics | null>(null);
  const [loadingVariants, setLoadingVariants] = useState(false);

  // Variants filter & sort
  const [searchQuery, setSearchQuery] = useState('');
  const [callOnly, setCallOnly] = useState(false);
  const [lowVafOnly, setLowVafOnly] = useState(false);
  const [truthPosOnly, setTruthPosOnly] = useState(false);
  const [sortField, setSortField] = useState<SortField>('pos_1based');
  const [sortAsc, setSortAsc] = useState<boolean>(true);

  // Side drawer state for clicked variant row
  const [drawerVariant, setDrawerVariant] = useState<VariantResult | null>(null);
  const [drawerLoading, setDrawerLoading] = useState(false);
  const [drawerGnomad, setDrawerGnomad] = useState<any>(null);

  // Explainability tab state
  const [explainKey, setExplainKey] = useState<string>(urlKey);
  const [explainVariant, setExplainVariant] = useState<VariantResult | null>(null);
  const [explainBamReads, setExplainBamReads] = useState<any>(null);

  // Annotation tab state
  const [annotations, setAnnotations] = useState<any[]>([]);
  const [loadingAnnotations, setLoadingAnnotations] = useState(false);
  const [clinvarHealth, setClinvarHealth] = useState<{ online: boolean; status_text: string } | null>(null);
  const [showAdhocClinvar, setShowAdhocClinvar] = useState(false);
  const [customChrom, setCustomChrom] = useState('chr21');
  const [customPos, setCustomPos] = useState('15043201');
  const [customRef, setCustomRef] = useState('G');
  const [customAlt, setCustomAlt] = useState('A');
  const [customResult, setCustomResult] = useState<any | null>(null);
  const [customLoading, setCustomLoading] = useState(false);

  // Population Filter tab state
  const [popThreshold, setPopThreshold] = useState<number>(0.001);
  const [popPayload, setPopPayload] = useState<any>(null);
  const [loadingPop, setLoadingPop] = useState(false);
  const [popSearch, setPopSearch] = useState('');
  const [popStatusFilter, setPopStatusFilter] = useState('ALL');

  // Initial jobs + system status fetch (always defaulting to seqc2-hcc1395-chr21-test200)
  useEffect(() => {
    Promise.all([
      api.listAnalyses().catch(() => ({ jobs: [] })),
      api.getSystemStatus().catch(() => null),
    ]).then(([res, sys]) => {
      const list = res.jobs || [];
      setJobs(list);
      setSysStatus(sys);
      if (sys?.clinvar_health) setClinvarHealth(sys.clinvar_health);
      const hasUrlJob = list.some((j) => j.id === urlJobId);
      if (!hasUrlJob) {
        const defaultMatch = list.find((j) => j.id === DEFAULT_JOB_ID);
        if (defaultMatch) setSelectedJobId(defaultMatch.id);
        else if (list.length > 0) setSelectedJobId(list[0].id);
      }
    });
  }, []);

  // Sync URL query params cleanly
  const switchTab = (tab: ResultsTab, extra?: Record<string, string>) => {
    const next: Record<string, string> = { tab, jobId: selectedJobId };
    if (tab === 'explainability' && explainKey) next.key = explainKey;
    if (extra) Object.assign(next, extra);
    setSearchParams(next);
  };

  // Load variants when job changes
  useEffect(() => {
    if (!selectedJobId) return;
    setLoadingVariants(true);
    api
      .getVariants(selectedJobId, { limit: 250 })
      .then((res: any) => {
        const items: VariantResult[] = res.items || [];
        setAllVariants(items);
        setTruthMetrics(res.truth_metrics || null);
        if (items.length > 0) {
          const picked = urlKey && items.some((i) => i.variant_key === urlKey) ? urlKey : items[0].variant_key;
          setExplainKey(picked);
        }
      })
      .catch(() => setAllVariants([]))
      .finally(() => setLoadingVariants(false));
  }, [selectedJobId]);

  // If navigated with ?key=... on variants tab, open the side drawer automatically
  useEffect(() => {
    if (activeTab === 'variants' && urlKey && selectedJobId && allVariants.length > 0) {
      const found = allVariants.find((v) => v.variant_key === urlKey);
      if (found && drawerVariant?.variant_key !== urlKey) {
        openVariantDrawer(found);
      }
    }
  }, [activeTab, urlKey, selectedJobId, allVariants.length]);

  // Load detailed explainability payload when Explainability tab is active
  useEffect(() => {
    if (activeTab !== 'explainability' || !selectedJobId || !explainKey) return;
    api
      .getVariantDetail(selectedJobId, explainKey)
      .then((res) => {
        setExplainVariant(res);
        if (res?.chrom && res?.pos_1based && res?.ref) {
          api
            .getJobLocusBamReads(selectedJobId, {
              chrom: res.chrom,
              pos_1based: res.pos_1based,
              ref: res.ref,
            })
            .then(setExplainBamReads)
            .catch(() => setExplainBamReads(null));
        }
      })
      .catch(() => setExplainVariant(null));
  }, [activeTab, selectedJobId, explainKey]);

  // Load Annotation tab data
  useEffect(() => {
    if (activeTab !== 'annotation' || !selectedJobId) return;
    setLoadingAnnotations(true);
    api
      .getJobAnnotations(selectedJobId)
      .then((res: any) => {
        setAnnotations(res.annotations || []);
        if (res.clinvar_health) setClinvarHealth(res.clinvar_health);
      })
      .catch(() => setAnnotations([]))
      .finally(() => setLoadingAnnotations(false));
  }, [activeTab, selectedJobId]);

  // Load Population Filter tab data for selectedJobId
  useEffect(() => {
    if (activeTab !== 'population' || !selectedJobId) return;
    setLoadingPop(true);
    api
      .getGnomadJobResults(selectedJobId, { threshold: popThreshold, max_batches: 2 })
      .then(setPopPayload)
      .catch(() => setPopPayload(null))
      .finally(() => setLoadingPop(false));
  }, [activeTab, selectedJobId]);

  const openVariantDrawer = (v: VariantResult) => {
    setDrawerLoading(true);
    setDrawerGnomad(null);
    setDrawerVariant(v);
    api
      .getVariantDetail(selectedJobId, v.variant_key)
      .then(setDrawerVariant)
      .catch(() => {})
      .finally(() => setDrawerLoading(false));

    api
      .filterGnomad({
        chrom: v.chrom,
        pos: v.pos_1based,
        ref: v.ref,
        alt: v.alt,
        threshold: 0.001,
        offline: true,
      })
      .then(setDrawerGnomad)
      .catch(() => {});
  };

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortAsc((prev) => !prev);
    } else {
      setSortField(field);
      setSortAsc(field === 'pos_1based');
    }
  };

  const filteredSortedVariants = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = allVariants.filter((v) => {
      if (callOnly && !v.is_variant_call) return false;
      if (lowVafOnly && !v.is_low_vaf) return false;
      if (truthPosOnly && v.truth_label !== 1) return false;
      if (!q) return true;
      return (
        v.variant_key.toLowerCase().includes(q) ||
        String(v.pos_1based).includes(q) ||
        v.ref.toLowerCase().includes(q) ||
        v.alt.toLowerCase().includes(q)
      );
    });

    list.sort((a, b) => {
      const av = Number(a[sortField] ?? 0);
      const bv = Number(b[sortField] ?? 0);
      return sortAsc ? av - bv : bv - av;
    });
    return list;
  }, [allVariants, callOnly, lowVafOnly, truthPosOnly, searchQuery, sortField, sortAsc]);

  const exportVariantsCsv = () => {
    const headers = [
      'variant_key',
      'chrom',
      'pos_1based',
      'ref',
      'alt',
      'depth',
      'alt_count',
      'vaf',
      'probability',
      'is_variant_call',
      'decision_threshold',
      'truth_label',
    ];
    const rows = filteredSortedVariants.map((v) => [
      v.variant_key,
      v.chrom,
      v.pos_1based,
      v.ref,
      v.alt,
      v.depth,
      v.alt_count,
      v.vaf.toFixed(6),
      v.probability.toFixed(6),
      v.is_variant_call ? 'CALL' : 'NON-VARIANT',
      v.decision_threshold,
      v.truth_label === null || v.truth_label === undefined ? 'N/A' : v.truth_label,
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `explainsomatic_${selectedJobId}_variants.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Population Filter live threshold re-evaluation
  const evaluatedPopCandidates = useMemo(() => {
    const raw = popPayload?.candidates || [];
    return raw.map((c: any) => {
      let computedStatus: 'Kept' | 'Flagged germline' | 'not found / unavailable' =
        'not found / unavailable';
      if (c.gnomad_status === 'found') {
        const afs = [c.af_sas, c.af_global].filter(
          (v: any): v is number => typeof v === 'number' && !Number.isNaN(v)
        );
        if (afs.length > 0) {
          computedStatus = Math.max(...afs) >= popThreshold ? 'Flagged germline' : 'Kept';
        }
      }
      return { ...c, live_status: computedStatus };
    });
  }, [popPayload, popThreshold]);

  const popCounts = useMemo(() => {
    let kept = 0;
    let flagged = 0;
    let notFound = 0;
    for (const c of evaluatedPopCandidates) {
      if (c.live_status === 'Flagged germline') flagged += 1;
      else if (c.live_status === 'Kept') kept += 1;
      else notFound += 1;
    }
    const before = evaluatedPopCandidates.length;
    return { before, after: before - flagged, kept, flagged, notFound };
  }, [evaluatedPopCandidates]);

  const popChartData = useMemo(() => {
    return evaluatedPopCandidates
      .filter((c: any) => c.gnomad_status === 'found' && (c.af_sas !== null || c.af_global !== null))
      .sort(
        (a: any, b: any) =>
          Math.max(b.af_sas ?? 0, b.af_global ?? 0) - Math.max(a.af_sas ?? 0, a.af_global ?? 0)
      )
      .slice(0, 20)
      .map((c: any) => ({
        name: c.rsid || `${c.chrom}:${c.pos}`,
        af_sas: c.af_sas ?? 0,
        af_global: c.af_global ?? 0,
      }));
  }, [evaluatedPopCandidates]);

  const filteredPopRows = useMemo(() => {
    const q = popSearch.trim().toLowerCase();
    return evaluatedPopCandidates.filter((c: any) => {
      if (popStatusFilter === 'FOUND' && c.gnomad_status !== 'found') return false;
      if (popStatusFilter === 'FLAGGED' && c.live_status !== 'Flagged germline') return false;
      if (popStatusFilter === 'KEPT' && c.live_status !== 'Kept') return false;
      if (!q) return true;
      return (
        c.variant_key.toLowerCase().includes(q) ||
        (c.rsid || '').toLowerCase().includes(q) ||
        String(c.pos).includes(q)
      );
    });
  }, [evaluatedPopCandidates, popSearch, popStatusFilter]);

  const handleAdhocClinvar = async (e: React.FormEvent) => {
    e.preventDefault();
    setCustomLoading(true);
    try {
      const posNum = parseInt(customPos, 10) || 1;
      const res = await fetch(
        `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=clinvar&term=${customChrom.replace('chr', '')}[chr]+AND+${posNum}[chrpos38]+AND+${customRef}[allele]+AND+${customAlt}[allele]&retmode=json`
      );
      const json = await res.json();
      const idList = json?.esearchresult?.idlist || [];
      if (idList.length > 0) {
        const sumRes = await fetch(
          `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=clinvar&id=${idList[0]}&retmode=json`
        );
        const sumJson = await sumRes.json();
        const doc = sumJson?.result?.[idList[0]] || {};
        setCustomResult({
          found: true,
          significance: doc.clinical_significance?.description || 'Unknown',
          condition: doc.trait_set?.[0]?.trait_name || 'Unspecified',
        });
      } else {
        setCustomResult({ found: false });
      }
    } catch {
      setCustomResult({ found: false, offline: true });
    } finally {
      setCustomLoading(false);
    }
  };

  const activeJob = jobs.find((j) => j.id === selectedJobId);
  const datasetName =
    selectedJobId === DEFAULT_JOB_ID
      ? DEFAULT_DATASET_LABEL
      : activeJob?.config?.dataset_name || activeJob?.summary?.dataset_name || selectedJobId;
  const checkpointName =
    activeJob?.config?.checkpoint_name || activeJob?.summary?.checkpoint_name || 'best.pt';
  const threshold =
    activeJob?.config?.decision_threshold ?? activeJob?.summary?.calibrated_threshold ?? 0.4485;
  const isMiniBamJob =
    selectedJobId !== DEFAULT_JOB_ID &&
    (datasetName.toLowerCase().includes('mini') || datasetName.toLowerCase().includes('demo'));

  const formatRate = (val: number | null | undefined) =>
    val !== null && val !== undefined ? `${(val * 100).toFixed(1)}%` : 'N/A';

  return (
    <PageTransition className="space-y-5">
      {/* Header + Job Selector */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
              Analysis Results
            </h1>
            <InfoTooltip text="Unified workspace displaying candidate variants, Grad-CAM/Cross-Attention explanations, ClinVar records, and gnomAD v4 germline filtering for the selected run." />
          </div>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Candidates, explanations, annotations, and population filtering.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {clinvarHealth && (
            <Badge variant={clinvarHealth.online ? 'success' : 'neutral'} size="sm">
              {clinvarHealth.status_text}
            </Badge>
          )}
          <div className="flex items-center gap-2">
            <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">Job:</label>
            <select
              value={selectedJobId}
              onChange={(e) => {
                const jid = e.target.value;
                setSelectedJobId(jid);
                setDrawerVariant(null);
                setSearchParams({ tab: activeTab, jobId: jid });
              }}
              className="text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-clinical-500"
            >
              {jobs.map((j) => (
                <option key={j.id} value={j.id}>
                  {j.id === DEFAULT_JOB_ID ? DEFAULT_DATASET_LABEL : `${j.config?.dataset_name || j.id}`}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Provenance & Tab Switcher */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
        <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 dark:bg-slate-800/80 p-1 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold">
          {(
            [
              { id: 'variants', label: 'Variants' },
              { id: 'explainability', label: 'Explainability' },
              { id: 'annotation', label: 'Annotation' },
              { id: 'population', label: 'Population Filter' },
            ] as { id: ResultsTab; label: string }[]
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => switchTab(t.id)}
              className={`px-3.5 py-1.5 rounded-lg transition-all ${
                activeTab === t.id
                  ? 'bg-white dark:bg-slate-900 text-clinical-700 dark:text-clinical-300 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300 font-mono">
          <span className="inline-flex items-center gap-1">
            <Database className="w-3.5 h-3.5 text-clinical-600 dark:text-clinical-400" />
            {datasetName}
          </span>
          <span>&bull;</span>
          <span>{checkpointName} (&tau;={Number(threshold).toFixed(4)})</span>
        </div>
      </div>

      {/* ===================================================================
          TAB 1: VARIANTS
          =================================================================== */}
      {activeTab === 'variants' && (
        <div className="space-y-4">
          {/* Metrics Strip */}
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <Card className="p-3.5!">
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 uppercase">Candidates</span>
              <div className="text-xl font-bold font-mono text-slate-900 dark:text-white mt-0.5">
                {allVariants.length}
              </div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                {truthMetrics?.retained_calls ?? 0} calls
              </span>
            </Card>
            <Card className="p-3.5!">
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 uppercase">Precision</span>
              <div className="text-xl font-bold font-mono text-slate-900 dark:text-white mt-0.5">
                {formatRate(truthMetrics?.precision)}
              </div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                TP={truthMetrics?.tp ?? 0} / FP={truthMetrics?.fp ?? 0}
              </span>
            </Card>
            <Card className="p-3.5!">
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 uppercase">Recall</span>
              <div className="text-xl font-bold font-mono text-emerald-600 dark:text-emerald-400 mt-0.5">
                {formatRate(truthMetrics?.recall)}
              </div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                TP={truthMetrics?.tp ?? 0} / FN={truthMetrics?.fn ?? 0}
              </span>
            </Card>
            <Card className="p-3.5!">
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 uppercase">Truth Split</span>
              <div className="text-xl font-bold font-mono text-slate-900 dark:text-white mt-0.5">
                {truthMetrics?.truth_positives ?? 0} pos
              </div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                {truthMetrics?.truth_negatives ?? 0} neg
              </span>
            </Card>
            <Card className="p-3.5!">
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 uppercase">Low-VAF (&lt;5%)</span>
              <div className="text-xl font-bold font-mono text-amber-600 dark:text-amber-400 mt-0.5">
                {truthMetrics?.low_vaf_candidates ?? 0}
              </div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                {truthMetrics?.low_vaf_positives ?? 0} truth pos
              </span>
            </Card>
          </div>

          <Card>
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 mb-4 border-b border-slate-100 dark:border-slate-800">
              <div className="flex flex-wrap items-center gap-3">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    placeholder="Filter locus or base..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="text-xs pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </div>
                <label className="flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input type="checkbox" checked={callOnly} onChange={(e) => setCallOnly(e.target.checked)} />
                  <span>Calls Only</span>
                </label>
                <label className="flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input type="checkbox" checked={lowVafOnly} onChange={(e) => setLowVafOnly(e.target.checked)} />
                  <span>Low-VAF (&lt;5%)</span>
                </label>
                <label className="flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input type="checkbox" checked={truthPosOnly} onChange={(e) => setTruthPosOnly(e.target.checked)} />
                  <span>Truth Pos Only</span>
                </label>
              </div>

              <div className="flex items-center gap-3">
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  <strong>{filteredSortedVariants.length}</strong> rows &middot; Click any row for drawer
                </span>
                <Button variant="outline" size="sm" onClick={exportVariantsCsv} icon={<Download className="w-3.5 h-3.5" />}>
                  Export CSV
                </Button>
              </div>
            </div>

            {loadingVariants ? (
              <LoadingIndicator message="Loading candidates..." />
            ) : filteredSortedVariants.length > 0 ? (
              <div className="overflow-x-auto max-h-[560px] overflow-y-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="sticky top-0 bg-slate-50 dark:bg-slate-900 z-10 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <tr>
                      <th className="py-2.5 px-3">
                        <button type="button" onClick={() => handleSort('pos_1based')} className="inline-flex items-center gap-1 font-semibold hover:text-slate-900 dark:hover:text-white">
                          Locus <ArrowUpDown className="w-3 h-3" />
                        </button>
                      </th>
                      <th className="py-2.5 px-3">Allele</th>
                      <th className="py-2.5 px-3">
                        <button type="button" onClick={() => handleSort('depth')} className="inline-flex items-center gap-1 font-semibold hover:text-slate-900 dark:hover:text-white">
                          Depth <ArrowUpDown className="w-3 h-3" />
                        </button>
                      </th>
                      <th className="py-2.5 px-3">Alt</th>
                      <th className="py-2.5 px-3">
                        <button type="button" onClick={() => handleSort('vaf')} className="inline-flex items-center gap-1 font-semibold hover:text-slate-900 dark:hover:text-white">
                          VAF <ArrowUpDown className="w-3 h-3" />
                        </button>
                      </th>
                      <th className="py-2.5 px-3">
                        <button type="button" onClick={() => handleSort('probability')} className="inline-flex items-center gap-1 font-semibold hover:text-slate-900 dark:hover:text-white">
                          Score <ArrowUpDown className="w-3 h-3" />
                        </button>
                      </th>
                      <th className="py-2.5 px-3">Call</th>
                      <th className="py-2.5 px-3">Truth</th>
                      <th className="py-2.5 px-3 text-right">Evidence</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredSortedVariants.map((v) => {
                      const isSelected = drawerVariant?.variant_key === v.variant_key;
                      return (
                        <tr
                          key={v.id}
                          onClick={() => openVariantDrawer(v)}
                          className={`cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-clinical-50 dark:bg-clinical-950/60'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                          }`}
                        >
                          <td className="py-2.5 px-3 font-mono font-medium text-slate-900 dark:text-white">
                            {v.chrom}:{v.pos_1based}
                          </td>
                          <td className="py-2.5 px-3 font-mono">
                            <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                              {v.ref} &rarr; {v.alt}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 font-mono">{v.depth}x</td>
                          <td className="py-2.5 px-3 font-mono">{v.alt_count}</td>
                          <td className="py-2.5 px-3 font-mono font-semibold">
                            {(v.vaf * 100).toFixed(1)}%
                            {v.is_low_vaf && (
                              <Badge variant="danger" size="sm" className="ml-1.5">&lt;5%</Badge>
                            )}
                          </td>
                          <td className="py-2.5 px-3 font-mono font-bold">{v.probability.toFixed(4)}</td>
                          <td className="py-2.5 px-3">
                            <Badge variant={v.is_variant_call ? 'primary' : 'neutral'} size="sm">
                              {v.is_variant_call ? 'CALL' : 'REF'}
                            </Badge>
                          </td>
                          <td className="py-2.5 px-3">
                            {v.truth_label === 1 ? (
                              <Badge variant={v.is_variant_call ? 'success' : 'danger'} size="sm">
                                {v.is_variant_call ? 'TP' : 'FN'}
                              </Badge>
                            ) : v.truth_label === 0 ? (
                              <Badge variant={v.is_variant_call ? 'warning' : 'neutral'} size="sm">
                                {v.is_variant_call ? 'FP' : 'TN'}
                              </Badge>
                            ) : (
                              <span className="text-slate-400">N/A</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={(e) => {
                                e.stopPropagation();
                                openVariantDrawer(v);
                              }}
                              icon={<Eye className="w-3.5 h-3.5 text-clinical-600 dark:text-clinical-400" />}
                            >
                              Inspect
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState title="No Matching Variants" description="Adjust filters to view candidate sites." />
            )}
          </Card>
        </div>
      )}

      {/* ===================================================================
          TAB 2: EXPLAINABILITY
          =================================================================== */}
      {activeTab === 'explainability' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-clinical-600 dark:text-clinical-400" />
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Candidate:</label>
              <select
                value={explainKey}
                onChange={(e) => {
                  setExplainKey(e.target.value);
                  setSearchParams({ tab: 'explainability', jobId: selectedJobId, key: e.target.value });
                }}
                className="text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5"
              >
                {allVariants.map((v) => (
                  <option key={v.id} value={v.variant_key}>
                    {v.variant_key} ({v.is_variant_call ? 'CALL' : 'REF'}, VAF {(v.vaf * 100).toFixed(1)}%, P={v.probability.toFixed(3)})
                  </option>
                ))}
              </select>
              <InfoTooltip text="Stream A Grad-CAM visualizes local pileup gradients (64 reads x 21 bp); Stream B visualizes attention across +-150 bp sequence context." />
            </div>

            {explainVariant && (
              <div className="flex items-center gap-2 text-xs font-mono">
                <Badge variant={explainVariant.is_variant_call ? 'primary' : 'neutral'} size="sm">
                  {explainVariant.is_variant_call ? 'CALL' : 'NON-VARIANT'}
                </Badge>
                <span>Score: <strong>{explainVariant.probability.toFixed(4)}</strong></span>
                <span>VAF: <strong>{(explainVariant.vaf * 100).toFixed(1)}%</strong> ({explainVariant.alt_count}/{explainVariant.depth})</span>
              </div>
            )}
          </div>

          {explainVariant ? (
            <div className="space-y-5">
              {/* Compact Read Alignment Window (hides DEMO_ read names unless mini BAM) */}
              <GenomicModelVisualizer
                variantKey={explainVariant.variant_key}
                chrom={explainVariant.chrom}
                pos1Based={explainVariant.pos_1based}
                refBase={explainVariant.ref}
                altBase={explainVariant.alt}
                depth={explainVariant.depth}
                altCount={explainVariant.alt_count}
                vaf={explainVariant.vaf}
                probability={explainVariant.probability}
                threshold={explainVariant.decision_threshold}
                isCall={Boolean(explainVariant.is_variant_call)}
                showModelDiagram={false}
                hideDemoNames={!isMiniBamJob}
                bamReadsData={explainBamReads}
              />

              {/* Grad-CAM Pileup Heatmap (fixed height + scroll inside component) */}
              <PileupHeatmap
                heatmap={explainVariant.explanation?.data?.pileup_heatmap || []}
                topReads={explainVariant.explanation?.top_reads || []}
                title={`Grad-CAM Pileup Attribution (${explainVariant.variant_key})`}
              />

              {/* Top-5 Attributed Reads */}
              {(explainVariant.explanation?.top_reads || []).length > 0 && (
                <Card title="Top-5 Attributed Reads">
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                    {(explainVariant.explanation?.top_reads || []).map(([readIdx, score], rank) => (
                      <div key={rank} className="p-3 glass-subtle rounded-lg">
                        <div className="flex items-center justify-between text-xs font-semibold">
                          <span>Rank #{rank + 1}</span>
                          <span className="font-mono text-amber-600 dark:text-amber-400">{score.toFixed(3)}</span>
                        </div>
                        <div className="text-xs font-mono text-slate-600 dark:text-slate-300 mt-1">
                          Read #{readIdx + 1}
                        </div>
                      </div>
                    ))}
                  </div>
                </Card>
              )}

              {/* 301-bp Sequence Context Attention Curve */}
              <ContextAttentionPlot
                attention={explainVariant.explanation?.data?.context_attention || []}
                topOffsets={explainVariant.explanation?.top_context_offsets || []}
              />
            </div>
          ) : (
            <LoadingIndicator message="Loading variant explanations..." />
          )}
        </div>
      )}

      {/* ===================================================================
          TAB 3: ANNOTATION (Single Table + Collapsible ClinVar Lookup)
          =================================================================== */}
      {activeTab === 'annotation' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300">
              <Tag className="w-4 h-4 text-clinical-600 dark:text-clinical-400" />
              <span>{clinvarHealth?.status_text || 'ClinVar: offline (cached results only)'}</span>
            </div>

            <button
              type="button"
              onClick={() => setShowAdhocClinvar((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700"
            >
              <Search className="w-3.5 h-3.5" />
              ClinVar Coordinate Lookup
              {showAdhocClinvar ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          </div>

          {showAdhocClinvar && (
            <Card className="p-4!">
              <form onSubmit={handleAdhocClinvar} className="flex flex-wrap items-end gap-3 text-xs">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">Chrom</label>
                  <input type="text" value={customChrom} onChange={(e) => setCustomChrom(e.target.value)} className="w-24 font-mono px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700" />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">Pos (GRCh38)</label>
                  <input type="text" value={customPos} onChange={(e) => setCustomPos(e.target.value)} className="w-32 font-mono px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700" />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">Ref</label>
                  <input type="text" value={customRef} onChange={(e) => setCustomRef(e.target.value)} className="w-16 font-mono uppercase px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700" />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">Alt</label>
                  <input type="text" value={customAlt} onChange={(e) => setCustomAlt(e.target.value)} className="w-16 font-mono uppercase px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700" />
                </div>
                <Button type="submit" variant="primary" size="sm" loading={customLoading}>
                  Query ClinVar
                </Button>
                {customResult && (
                  <div className="text-xs font-mono px-3 py-1.5 rounded-lg glass-subtle">
                    {customResult.found
                      ? `${customResult.significance} (${customResult.condition})`
                      : customResult.offline
                      ? 'ClinVar: offline (cached results only)'
                      : 'Not found in ClinVar'}
                  </div>
                )}
              </form>
            </Card>
          )}

          <Card noPadding>
            {loadingAnnotations ? (
              <div className="p-6"><LoadingIndicator message="Loading annotations..." /></div>
            ) : annotations.length > 0 ? (
              <div className="overflow-x-auto max-h-[560px] overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Variant</th>
                      <th className="px-4 py-3 font-semibold">ClinVar</th>
                      <th className="px-4 py-3 font-semibold">Population AF (SAS / Global)</th>
                      <th className="px-4 py-3 font-semibold">Flag</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {annotations.map((row, idx) => (
                      <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                        <td className="px-4 py-2.5 font-mono font-medium text-slate-900 dark:text-white">
                          <button
                            type="button"
                            onClick={() => {
                              const match = allVariants.find((v) => v.variant_key === row.variant_key);
                              if (match) {
                                switchTab('variants', { key: row.variant_key });
                                openVariantDrawer(match);
                              }
                            }}
                            className="text-clinical-600 dark:text-clinical-400 hover:underline inline-flex items-center gap-1"
                          >
                            {row.variant_key}
                            <ExternalLink className="w-3 h-3 opacity-60" />
                          </button>
                        </td>
                        <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">
                          {row.clinvar?.summary || 'ClinVar: offline (cached results only)'}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-slate-700 dark:text-slate-300">
                          {row.population_af?.af_sas !== null || row.population_af?.af_global !== null ? (
                            <span>
                              SAS: {formatAF(row.population_af?.af_sas)} &middot; Global:{' '}
                              {formatAF(row.population_af?.af_global)}
                            </span>
                          ) : (
                            <span className="text-slate-400">not found / unavailable</span>
                          )}
                        </td>
                        <td className="px-4 py-2.5">
                          <Badge
                            variant={
                              row.flag === 'Germline (gnomAD)'
                                ? 'danger'
                                : row.flag === 'ClinVar Match'
                                ? 'warning'
                                : row.flag === 'Somatic Call'
                                ? 'primary'
                                : 'neutral'
                            }
                            size="sm"
                          >
                            {row.flag}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="p-6"><EmptyState title="No Annotations" description="No variants available for this job." /></div>
            )}
          </Card>
        </div>
      )}

      {/* ===================================================================
          TAB 4: POPULATION FILTER (gnomAD v4)
          =================================================================== */}
      {activeTab === 'population' && (
        <div className="space-y-5">
          {loadingPop ? (
            <LoadingIndicator message="Loading gnomAD v4 lookups..." />
          ) : (popPayload?.summary?.found_in_gnomad ?? 0) === 0 ? (
            <Card>
              <div className="py-6 text-center text-sm text-slate-600 dark:text-slate-300">
                No lookups for this job
              </div>
            </Card>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                  <Filter className="w-4 h-4 text-tealAccent-600 dark:text-tealAccent-400" />
                  <span>gnomAD v4 (GRCh38 &middot; South Asian &amp; Global)</span>
                  <InfoTooltip text="Variants in gnomAD r4 with max(AF_SAS, AF_global) >= threshold are flagged as likely germline polymorphisms." />
                </div>
                {popPayload?.mode === 'offline_cached' && (
                  <Badge variant="warning" size="sm">
                    <WifiOff className="w-3 h-3 mr-1" />
                    offline - showing cached results
                  </Badge>
                )}
              </div>

              {/* 4 Counters */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <Card className="p-4!">
                  <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 uppercase">Before Filtering</span>
                  <div className="text-2xl font-bold font-mono text-slate-900 dark:text-white mt-1">
                    <AnimatedCounter value={popCounts.before} />
                  </div>
                </Card>
                <Card className="p-4!">
                  <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 uppercase">After Filtering (Kept)</span>
                  <div className="text-2xl font-bold font-mono text-emerald-600 dark:text-emerald-400 mt-1">
                    <AnimatedCounter value={popCounts.after} />
                  </div>
                </Card>
                <Card className="p-4!">
                  <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 uppercase">Flagged Germline</span>
                  <div className="text-2xl font-bold font-mono text-rose-600 dark:text-rose-400 mt-1">
                    <AnimatedCounter value={popCounts.flagged} />
                  </div>
                </Card>
                <Card className="p-4!">
                  <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 uppercase">Found in gnomAD v4</span>
                  <div className="text-2xl font-bold font-mono text-slate-900 dark:text-white mt-1">
                    <AnimatedCounter value={popCounts.kept + popCounts.flagged} />
                  </div>
                </Card>
              </div>

              {/* Slider + Bar Chart */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                <Card title="Germline AF Cutoff">
                  <div className="space-y-4">
                    <div className="p-3.5 rounded-xl glass-subtle">
                      <div className="flex items-center justify-between mb-2 text-xs">
                        <span className="font-semibold text-slate-600 dark:text-slate-300">Threshold</span>
                        <span className="font-mono font-bold text-clinical-600 dark:text-clinical-400">
                          {popThreshold.toFixed(4)} ({(popThreshold * 100).toFixed(2)}%)
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.0001}
                        max={0.05}
                        step={0.0001}
                        value={popThreshold}
                        onChange={(e) => setPopThreshold(parseFloat(e.target.value))}
                        className="w-full accent-clinical-600 cursor-pointer"
                      />
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {THRESHOLD_PRESETS.map((p) => (
                        <button
                          key={p.value}
                          type="button"
                          onClick={() => setPopThreshold(p.value)}
                          className={`px-2.5 py-1 rounded-lg text-xs font-mono border transition-colors ${
                            Math.abs(popThreshold - p.value) < 1e-6
                              ? 'bg-clinical-600 text-white border-clinical-600'
                              : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </Card>

                <Card className="lg:col-span-2" title="Allele Frequency by Candidate (Top 20 in gnomAD)">
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={popChartData} margin={{ top: 10, right: 16, left: 4, bottom: 24 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
                        <XAxis dataKey="name" angle={-25} textAnchor="end" height={50} tick={{ fontSize: 10, fill: '#94a3b8' }} />
                        <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} tickFormatter={(v) => `${(Number(v) * 100).toFixed(0)}%`} />
                        <Tooltip
                          formatter={(val: any) => [`${(Number(val) * 100).toFixed(4)}%`, 'AF']}
                          contentStyle={{ backgroundColor: '#0f172a', border: '1px solid #334155', borderRadius: '0.5rem', color: '#f8fafc', fontSize: '12px' }}
                        />
                        <Legend wrapperStyle={{ fontSize: '12px' }} />
                        <ReferenceLine y={popThreshold} stroke="#e11d48" strokeDasharray="4 4" />
                        <Bar dataKey="af_sas" name="AF (SAS)" fill="#0d9488" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="af_global" name="AF (Global)" fill="#0284c7" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </Card>
              </div>

              {/* Population Candidate Table */}
              <Card
                title={`Filtered Candidates (${filteredPopRows.length})`}
                noPadding
                action={
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={popSearch}
                      onChange={(e) => setPopSearch(e.target.value)}
                      placeholder="Search locus or rsID..."
                      className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700"
                    />
                    <select
                      value={popStatusFilter}
                      onChange={(e) => setPopStatusFilter(e.target.value)}
                      className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700"
                    >
                      <option value="ALL">All ({evaluatedPopCandidates.length})</option>
                      <option value="FOUND">Found ({popCounts.kept + popCounts.flagged})</option>
                      <option value="FLAGGED">Flagged ({popCounts.flagged})</option>
                      <option value="KEPT">Kept ({popCounts.kept})</option>
                    </select>
                  </div>
                }
              >
                <div className="overflow-x-auto max-h-[480px] overflow-y-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                      <tr>
                        <th className="px-4 py-2.5 font-semibold">Candidate</th>
                        <th className="px-4 py-2.5 font-semibold">rsID</th>
                        <th className="px-4 py-2.5 font-semibold text-right">VAF</th>
                        <th className="px-4 py-2.5 font-semibold text-right">AF (SAS)</th>
                        <th className="px-4 py-2.5 font-semibold text-right">AF (Global)</th>
                        <th className="px-4 py-2.5 font-semibold">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {filteredPopRows.map((row: any) => (
                        <tr key={`${row.variant_id}-${row.id}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                          <td className="px-4 py-2.5 font-mono font-medium text-slate-900 dark:text-white">{row.variant_key}</td>
                          <td className="px-4 py-2.5 font-mono text-slate-600 dark:text-slate-300">{row.rsid || '-'}</td>
                          <td className="px-4 py-2.5 font-mono text-right">{(row.vaf * 100).toFixed(1)}%</td>
                          <td className="px-4 py-2.5 font-mono text-right">{formatAF(row.af_sas)}</td>
                          <td className="px-4 py-2.5 font-mono text-right">{formatAF(row.af_global)}</td>
                          <td className="px-4 py-2.5">
                            <Badge
                              variant={
                                row.live_status === 'Flagged germline'
                                  ? 'danger'
                                  : row.live_status === 'Kept'
                                  ? 'success'
                                  : 'neutral'
                              }
                              size="sm"
                            >
                              {row.live_status}
                            </Badge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            </>
          )}
        </div>
      )}

      {/* ===================================================================
          SIDE DRAWER: Row-Click Variant Inspector
          =================================================================== */}
      <AnimatePresence>
        {drawerVariant && (
          <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true">
            <motion.div
              initial={prefersReduced ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setDrawerVariant(null)}
              className="fixed inset-0 bg-slate-900/50 dark:bg-black/70 backdrop-blur-xs"
            />
            <motion.div
              initial={prefersReduced ? false : { x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ duration: prefersReduced ? 0 : 0.24, ease: [0.22, 1, 0.36, 1] }}
              className="relative w-full max-w-2xl bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 h-full overflow-y-auto shadow-2xl p-6 space-y-5 z-10"
            >
              <div className="flex items-start justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-lg font-bold font-mono text-slate-900 dark:text-white">
                      {drawerVariant.variant_key}
                    </h2>
                    <Badge variant={drawerVariant.is_variant_call ? 'primary' : 'neutral'} size="sm">
                      {drawerVariant.is_variant_call ? 'CALL' : 'NON-VARIANT'}
                    </Badge>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-mono mt-1">
                    Score {drawerVariant.probability.toFixed(4)} (&tau;={drawerVariant.decision_threshold.toFixed(4)}) &middot; VAF{' '}
                    {(drawerVariant.vaf * 100).toFixed(2)}% ({drawerVariant.alt_count}/{drawerVariant.depth})
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDrawerVariant(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
                  aria-label="Close variant drawer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {drawerLoading ? (
                <LoadingIndicator message="Loading variant evidence..." />
              ) : (
                <>
                  {/* Annotation Strip inside Drawer */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="p-3 glass-subtle rounded-xl">
                      <div className="font-bold text-slate-800 dark:text-slate-100 mb-1">gnomAD v4 (GRCh38)</div>
                      <div className="font-mono text-[11px] text-slate-600 dark:text-slate-300">
                        SAS: {formatAF(drawerGnomad?.af_sas)} &middot; Global: {formatAF(drawerGnomad?.af_global)}
                      </div>
                      <div className="mt-1">
                        <Badge
                          variant={
                            drawerGnomad?.filter_status === 'Flagged germline'
                              ? 'danger'
                              : drawerGnomad?.filter_status === 'Kept'
                              ? 'success'
                              : 'neutral'
                          }
                          size="sm"
                        >
                          {drawerGnomad?.filter_status || 'not found / unavailable'}
                        </Badge>
                      </div>
                    </div>

                    <div className="p-3 glass-subtle rounded-xl">
                      <div className="font-bold text-slate-800 dark:text-slate-100 mb-1">ClinVar Status</div>
                      <div className="text-[11px] text-slate-600 dark:text-slate-300">
                        {clinvarHealth?.status_text || 'ClinVar: offline (cached results only)'}
                      </div>
                    </div>
                  </div>

                  {/* Grad-CAM Pileup Heatmap */}
                  <PileupHeatmap
                    heatmap={drawerVariant.explanation?.data?.pileup_heatmap || []}
                    topReads={drawerVariant.explanation?.top_reads || []}
                    title="Grad-CAM Read Pileup (64x21)"
                  />

                  {/* Attention Curve */}
                  <ContextAttentionPlot
                    attention={drawerVariant.explanation?.data?.context_attention || []}
                    topOffsets={drawerVariant.explanation?.top_context_offsets || []}
                  />
                </>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </PageTransition>
  );
};

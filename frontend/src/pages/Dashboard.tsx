import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Percent, Sparkles, FileText } from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Cell,
} from 'recharts';
import { Card } from '../components/Card';
import { Badge } from '../components/Badge';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { InfoTooltip } from '../components/InfoTooltip';
import { PipelineFlowDiagram } from '../components/StageProgress';
import {
  AnimatedCounter,
  DashboardSkeleton,
  PageTransition,
  StaggerGrid,
  StaggerItem,
} from '../components/MotionPrimitives';
import { api } from '../services/api';
import { DashboardMetrics, AnalysisJob, SystemStatus } from '../types';

const DEFAULT_JOB_ID = 'seqc2-hcc1395-chr21-test200';
const DEFAULT_DATASET_LABEL = 'SEQC2 HCC1395 chr21 evaluation (200 candidates)';
const VAF_TIER_ORDER = ['0-5%', '5-10%', '10-20%', '20-50%', '50%+'] as const;

const STAGE_ROUTES = [
  `/results?tab=variants&jobId=${DEFAULT_JOB_ID}`,
  `/results?tab=variants&jobId=${DEFAULT_JOB_ID}`,
  `/results?tab=variants&jobId=${DEFAULT_JOB_ID}`,
  `/results?tab=variants&jobId=${DEFAULT_JOB_ID}`,
  `/results?tab=explainability&jobId=${DEFAULT_JOB_ID}`,
  `/results?tab=explainability&jobId=${DEFAULT_JOB_ID}`,
  `/results?tab=annotation&jobId=${DEFAULT_JOB_ID}`,
  `/reports?jobId=${DEFAULT_JOB_ID}`,
];

export const Dashboard: React.FC = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [recentJobs, setRecentJobs] = useState<AnalysisJob[]>([]);
  const [sysStatus, setSysStatus] = useState<SystemStatus | null>(null);

  useEffect(() => {
    Promise.all([
      api.getDashboard().catch(() => ({ metrics: null, recent_jobs: [] })),
      api.getSystemStatus().catch(() => null),
    ]).then(([dashData, statusData]) => {
      if (dashData) {
        setMetrics(dashData.metrics);
        setRecentJobs(dashData.recent_jobs || []);
      }
      setSysStatus(statusData);
      setLoading(false);
    });
  }, []);

  if (loading) {
    return (
      <PageTransition>
        <DashboardSkeleton />
      </PageTransition>
    );
  }

  const defaultJob = recentJobs.find((j) => j.id === DEFAULT_JOB_ID) || recentJobs[0] || null;
  const datasetName =
    defaultJob?.id === DEFAULT_JOB_ID
      ? DEFAULT_DATASET_LABEL
      : defaultJob?.config?.dataset_name || DEFAULT_DATASET_LABEL;
  const checkpointName =
    defaultJob?.config?.checkpoint_name || defaultJob?.summary?.checkpoint_name || 'best.pt';

  const truth = metrics?.truth_metrics;
  const precisionPct = truth && truth.precision !== null ? truth.precision * 100 : null;
  const recallPct = truth && truth.recall !== null ? truth.recall * 100 : null;

  const vafChartData = metrics?.vaf_distribution
    ? VAF_TIER_ORDER.map((tier) => ({
        tier,
        count: metrics.vaf_distribution[tier] ?? 0,
      }))
    : [];

  const COLORS = ['#f43f5e', '#f97316', '#0ea5e9', '#0d9488', '#6366f1'];

  return (
    <PageTransition className="space-y-6">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-clinical-700 via-clinical-800 to-slate-900 dark:from-clinical-900 dark:via-slate-900 dark:to-tealAccent-950 rounded-2xl p-6 text-white shadow-md border border-clinical-600/40 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-1.5">
            <span className="text-[11px] font-bold bg-white/15 text-white px-2.5 py-0.5 rounded-full border border-white/25">
              {datasetName}
            </span>
            <span className="text-[11px] font-mono text-slate-200">
              {checkpointName} &bull; {sysStatus?.clinvar_health?.status_text || 'ClinVar: offline (cached results only)'}
            </span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight">ExplainSomatic Dashboard</h1>
          <p className="text-sm text-slate-200 mt-1">
            Dual-stream somatic calling and interpretability overview.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <Link to={`/results?tab=variants&jobId=${DEFAULT_JOB_ID}`}>
            <Button variant="secondary" size="md" icon={<ArrowRight className="w-4 h-4" />}>
              Inspect Results
            </Button>
          </Link>
          <Link to={`/results?tab=population&jobId=${DEFAULT_JOB_ID}`}>
            <Button
              variant="outline"
              size="md"
              className="bg-slate-900/60 text-white border-white/30 hover:bg-slate-800"
            >
              Population Filter
            </Button>
          </Link>
        </div>
      </div>

      {/* 6 Metrics Cards */}
      <StaggerGrid className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
        <StaggerItem>
          <Card className="p-4! h-full">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Evaluated Candidates
            </span>
            <div className="text-2xl font-bold font-mono text-slate-900 dark:text-white mt-1">
              <AnimatedCounter value={metrics?.total_candidates ?? 0} />
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 block">
              chr21 test split
            </span>
          </Card>
        </StaggerItem>

        <StaggerItem>
          <Card className="p-4! h-full">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Retained Calls
            </span>
            <div className="text-2xl font-bold font-mono text-clinical-600 dark:text-clinical-400 mt-1">
              <AnimatedCounter value={metrics?.retained_calls ?? 0} />
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 block">
              TP: {truth?.tp ?? 0} &bull; FP: {truth?.fp ?? 0}
            </span>
          </Card>
        </StaggerItem>

        <StaggerItem>
          <Card className="p-4! h-full">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Observed Precision
            </span>
            <div className="text-2xl font-bold font-mono text-slate-900 dark:text-white mt-1">
              {precisionPct !== null ? (
                <AnimatedCounter value={precisionPct} decimals={1} suffix="%" />
              ) : (
                'N/A'
              )}
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 block">
              subset: {truth?.truth_positives ?? 65} pos / {truth?.truth_negatives ?? 135} neg
            </span>
          </Card>
        </StaggerItem>

        <StaggerItem>
          <Card className="p-4! h-full">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Observed Recall
            </span>
            <div className="text-2xl font-bold font-mono text-emerald-600 dark:text-emerald-400 mt-1">
              {recallPct !== null ? (
                <AnimatedCounter value={recallPct} decimals={1} suffix="%" />
              ) : (
                'N/A'
              )}
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 block">
              {truth?.tp ?? 0} / {truth?.truth_positives ?? 0} true pos
            </span>
          </Card>
        </StaggerItem>

        <StaggerItem>
          <Card className="p-4! h-full">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Low-VAF (&lt;5%)
            </span>
            <div className="text-2xl font-bold font-mono text-amber-600 dark:text-amber-400 mt-1">
              <AnimatedCounter value={metrics?.low_vaf_candidates ?? 0} />
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 block">
              {truth?.low_vaf_positives ?? 0} truth pos ({truth?.low_vaf_tp ?? 0} called)
            </span>
          </Card>
        </StaggerItem>

        <StaggerItem>
          <Card className="p-4! h-full">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Calibrated Cutoff
            </span>
            <div className="text-2xl font-bold font-mono text-slate-800 dark:text-slate-100 mt-1">
              {sysStatus?.calibrated_threshold
                ? sysStatus.calibrated_threshold.toFixed(4)
                : '0.4485'}
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 block">
              From {checkpointName}
            </span>
          </Card>
        </StaggerItem>
      </StaggerGrid>

      {/* Clickable 8-Stage Pipeline Flow */}
      <Card
        title="Analysis Pipeline Flow"
        subtitle="Click any stage to open the corresponding Results view."
        action={
          <InfoTooltip text="Stages link directly to Variants, Explainability, Annotation, and Clinical Reports." />
        }
      >
        <PipelineFlowDiagram
          activeIndex={3}
          completedCount={8}
          isRunning={false}
          onSelectStep={(idx) => navigate(STAGE_ROUTES[idx] || `/results?tab=variants&jobId=${DEFAULT_JOB_ID}`)}
        />
      </Card>

      {/* Ascending VAF Bar Chart */}
      <Card
        title="Candidate VAF Distribution"
        subtitle="Observed variant allele fractions across SEQC2 chr21 candidates."
      >
        {vafChartData.length > 0 && (metrics?.total_candidates ?? 0) > 0 ? (
          <div className="h-64 w-full pt-2">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={vafChartData} margin={{ top: 10, right: 16, left: -10, bottom: 0 }}>
                <XAxis
                  dataKey="tier"
                  tickLine={false}
                  axisLine={{ stroke: '#94a3b8', strokeOpacity: 0.3 }}
                  tick={{ fontSize: 12, fill: '#94a3b8' }}
                />
                <YAxis
                  tickLine={false}
                  axisLine={{ stroke: '#94a3b8', strokeOpacity: 0.3 }}
                  tick={{ fontSize: 12, fill: '#94a3b8' }}
                  allowDecimals={false}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    if (active && payload && payload.length) {
                      const item = payload[0].payload;
                      return (
                        <div className="bg-slate-900 text-white p-2.5 rounded-lg text-xs font-mono shadow-md border border-slate-700">
                          <div>VAF Tier: <strong>{item.tier}</strong></div>
                          <div className="text-clinical-300">Candidates: <strong>{item.count}</strong></div>
                        </div>
                      );
                    }
                    return null;
                  }}
                />
                <Bar dataKey="count" radius={[4, 4, 0, 0]}>
                  {vafChartData.map((_, index) => (
                    <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <EmptyState
            icon={<Percent className="w-6 h-6 text-slate-400" />}
            title="No VAF Data"
            description="No evaluation candidates loaded."
          />
        )}
      </Card>

      {/* Recent Jobs Table */}
      <Card
        title="Analysis Jobs"
        action={
          <Link
            to="/history"
            className="text-xs font-semibold text-clinical-600 dark:text-clinical-400 hover:underline flex items-center gap-1"
          >
            View History <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        }
      >
        {recentJobs.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-medium">
                  <th className="py-2.5 px-3">Job ID</th>
                  <th className="py-2.5 px-3">Dataset</th>
                  <th className="py-2.5 px-3">Checkpoint</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Candidates</th>
                  <th className="py-2.5 px-3">Calls</th>
                  <th className="py-2.5 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {recentJobs.map((job) => (
                  <tr key={job.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-3 font-mono font-medium text-slate-900 dark:text-slate-100">
                      {job.id}
                    </td>
                    <td className="py-3 px-3 font-medium text-slate-800 dark:text-slate-200">
                      {job.id === DEFAULT_JOB_ID
                        ? DEFAULT_DATASET_LABEL
                        : job.config?.dataset_name || job.summary?.dataset_name || '-'}
                    </td>
                    <td className="py-3 px-3 font-mono text-slate-600 dark:text-slate-400">
                      {job.config?.checkpoint_name || job.summary?.checkpoint_name || 'best.pt'}
                    </td>
                    <td className="py-3 px-3">
                      <Badge
                        variant={
                          job.status === 'completed'
                            ? 'success'
                            : job.status === 'failed'
                            ? 'danger'
                            : 'primary'
                        }
                        size="sm"
                      >
                        {job.status.toUpperCase()}
                      </Badge>
                    </td>
                    <td className="py-3 px-3 font-mono">{job.summary?.total_candidates ?? '-'}</td>
                    <td className="py-3 px-3 text-clinical-600 dark:text-clinical-400 font-mono font-semibold">
                      {job.summary?.retained_calls ?? '-'}
                    </td>
                    <td className="py-3 px-3 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <Link to={`/results?tab=variants&jobId=${job.id}`}>
                          <Button variant="outline" size="sm">Results</Button>
                        </Link>
                        <Link to={`/results?tab=explainability&jobId=${job.id}`}>
                          <Button variant="ghost" size="sm" icon={<Sparkles className="w-3.5 h-3.5 text-clinical-600 dark:text-clinical-400" />}>
                            Explain
                          </Button>
                        </Link>
                        <Link to={`/reports?jobId=${job.id}`}>
                          <Button variant="ghost" size="sm" icon={<FileText className="w-3.5 h-3.5" />}>
                            Report
                          </Button>
                        </Link>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState title="No Analyses Found" description="No jobs registered." />
        )}
      </Card>
    </PageTransition>
  );
};

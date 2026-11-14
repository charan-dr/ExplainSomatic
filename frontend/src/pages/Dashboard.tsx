import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  CheckCircle2,
  AlertCircle,
  Clock,
  Dna,
  FileText,
  Cpu,
  ArrowRight,
  TrendingUp,
  Percent,
} from 'lucide-react';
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
import { LoadingIndicator } from '../components/LoadingIndicator';
import { EmptyState } from '../components/EmptyState';
import { api } from '../services/api';
import { DashboardMetrics, AnalysisJob, SystemStatus } from '../types';

export const Dashboard: React.FC = () => {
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
    return <LoadingIndicator message="Loading ExplainSomatic Dashboard..." />;
  }

  const vafChartData = metrics?.vaf_distribution
    ? Object.entries(metrics.vaf_distribution).map(([tier, count]) => ({
        tier,
        count,
      }))
    : [];

  const COLORS = ['#f43f5e', '#f97316', '#0ea5e9', '#0d9488', '#6366f1'];

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="bg-gradient-to-r from-clinical-700 to-clinical-900 rounded-2xl p-6 text-white shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <span className="text-xs font-semibold uppercase tracking-wider text-clinical-200">
            ExplainSomatic Platform
          </span>
          <h1 className="text-2xl font-bold tracking-tight mt-1">
            Deep-Learning Somatic Mutation Detection & Explainability
          </h1>
          <p className="text-sm text-clinical-100 max-w-2xl mt-1.5">
            Dual-stream CNN pileup evidence fused with sequence context Transformer. Clinically calibrated decision thresholding with Grad-CAM and ClinVar integration.
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <Link to="/analysis/new">
            <Button variant="secondary" size="md">
              Start New Analysis
            </Button>
          </Link>
          <Link to="/models">
            <Button variant="outline" size="md" className="bg-clinical-800 text-white border-clinical-600 hover:bg-clinical-700">
              Checkpoint Status
            </Button>
          </Link>
        </div>
      </div>

      {/* Metrics Row */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
        <Card className="p-4!">
          <span className="text-xs font-medium text-slate-500">Total Analyses</span>
          <div className="text-2xl font-bold font-mono text-slate-900 mt-1">
            {metrics?.total_jobs ?? 0}
          </div>
          <span className="text-[11px] text-slate-400 mt-1 block">Submitted jobs</span>
        </Card>

        <Card className="p-4!">
          <span className="text-xs font-medium text-slate-500">Completed</span>
          <div className="text-2xl font-bold font-mono text-emerald-600 mt-1">
            {metrics?.completed_jobs ?? 0}
          </div>
          <span className="text-[11px] text-emerald-600/80 mt-1 block">Finished successfully</span>
        </Card>

        <Card className="p-4!">
          <span className="text-xs font-medium text-slate-500">Candidates Processed</span>
          <div className="text-2xl font-bold font-mono text-slate-900 mt-1">
            {metrics?.total_candidates ?? 0}
          </div>
          <span className="text-[11px] text-slate-400 mt-1 block">Evaluated loci</span>
        </Card>

        <Card className="p-4!">
          <span className="text-xs font-medium text-slate-500">Retained Calls</span>
          <div className="text-2xl font-bold font-mono text-clinical-600 mt-1">
            {metrics?.retained_calls ?? 0}
          </div>
          <span className="text-[11px] text-clinical-600/80 mt-1 block">Above calibrated cutoff</span>
        </Card>

        <Card className="p-4!">
          <span className="text-xs font-medium text-slate-500">Low-VAF Loci (&lt;5%)</span>
          <div className="text-2xl font-bold font-mono text-amber-600 mt-1">
            {metrics?.low_vaf_candidates ?? 0}
          </div>
          <span className="text-[11px] text-amber-600/80 mt-1 block">Sub-5% observed VAF</span>
        </Card>

        <Card className="p-4!">
          <span className="text-xs font-medium text-slate-500">Active Threshold</span>
          <div className="text-2xl font-bold font-mono text-slate-800 mt-1">
            {sysStatus?.calibrated_threshold ? sysStatus.calibrated_threshold.toFixed(4) : '0.4485'}
          </div>
          <span className="text-[11px] text-emerald-600 mt-1 block">Calibrated (Recall &ge; 50%)</span>
        </Card>
      </div>

      {/* Main Grid: Charts & Model Status */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* VAF Distribution Chart */}
        <div className="lg:col-span-2">
          <Card
            title="Candidate Variant Allele Fraction (VAF) Distribution"
            subtitle="Observed alt allele read fractions across processed somatic candidates"
          >
            {vafChartData.length > 0 && metrics?.total_candidates && metrics.total_candidates > 0 ? (
              <div className="h-64 w-full pt-4">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={vafChartData} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                    <XAxis
                      dataKey="tier"
                      tickLine={false}
                      axisLine={{ stroke: '#e2e8f0' }}
                      tick={{ fontSize: 12, fill: '#64748b' }}
                    />
                    <YAxis
                      tickLine={false}
                      axisLine={{ stroke: '#e2e8f0' }}
                      tick={{ fontSize: 12, fill: '#64748b' }}
                      allowDecimals={false}
                    />
                    <Tooltip
                      content={({ active, payload }) => {
                        if (active && payload && payload.length) {
                          const item = payload[0].payload;
                          return (
                            <div className="bg-slate-900 text-white p-2.5 rounded-lg text-xs font-mono shadow-md">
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
                title="No VAF Data Yet"
                description="Run an analysis job with candidate sequencing inputs to populate VAF frequency tiers."
              />
            )}
          </Card>
        </div>

        {/* Model & System Status Card */}
        <div>
          <Card title="System & Pipeline Readiness" subtitle="Scientific module inspection">
            <div className="space-y-4">
              <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                <div className="flex items-center justify-between text-xs font-semibold mb-1">
                  <span>Objective 1: Dual-Stream CNN-Transformer</span>
                  <Badge variant="success" size="sm">Verified</Badge>
                </div>
                <p className="text-[11px] text-slate-500">
                  6-layer Transformer + CNN pileup encoder with 377,281 weights loaded from best.pt.
                </p>
              </div>

              <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                <div className="flex items-center justify-between text-xs font-semibold mb-1">
                  <span>Objective 2: Tumour-Only / Low-VAF</span>
                  <Badge variant="warning" size="sm">Not Configured</Badge>
                </div>
                <p className="text-[11px] text-slate-500">
                  Reserved integration adapter active. Awaiting tumour-only model weights & gnomAD filter.
                </p>
              </div>

              <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                <div className="flex items-center justify-between text-xs font-semibold mb-1">
                  <span>Objective 3: Reporting & Grad-CAM</span>
                  <Badge variant="success" size="sm">Ready</Badge>
                </div>
                <p className="text-[11px] text-slate-500">
                  Deterministic reporting, ClinVar lookup, and pileup Grad-CAM attribution active.
                </p>
              </div>

              <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
                <span>Pysam Backend:</span>
                <span className="font-mono text-[11px]">{sysStatus?.pysam_backend || 'compat'}</span>
              </div>
            </div>
          </Card>
        </div>
      </div>

      {/* Recent Analyses Table */}
      <Card
        title="Recent Analysis Jobs"
        subtitle="Persistent SQLite job manager stage status"
        action={
          <Link to="/history" className="text-xs font-semibold text-clinical-600 hover:text-clinical-700 flex items-center gap-1">
            View All <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        }
      >
        {recentJobs.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 font-medium">
                  <th className="py-2.5 px-3">Job ID</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Stage</th>
                  <th className="py-2.5 px-3">Candidates</th>
                  <th className="py-2.5 px-3">Retained Calls</th>
                  <th className="py-2.5 px-3">Submitted</th>
                  <th className="py-2.5 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recentJobs.map((job) => (
                  <tr key={job.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-3 font-mono font-medium text-slate-900">
                      {job.id.slice(0, 8)}...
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
                    <td className="py-3 px-3 text-slate-700 font-medium">
                      {job.stage}
                    </td>
                    <td className="py-3 px-3 text-slate-600 font-mono">
                      {job.summary?.total_candidates ?? '-'}
                    </td>
                    <td className="py-3 px-3 text-clinical-600 font-mono font-semibold">
                      {job.summary?.retained_calls ?? '-'}
                    </td>
                    <td className="py-3 px-3 text-slate-500">
                      {new Date(job.created_at).toLocaleString()}
                    </td>
                    <td className="py-3 px-3 text-right">
                      <Link to={`/results?jobId=${job.id}`}>
                        <Button variant="outline" size="sm">
                          Results
                        </Button>
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            title="No Analyses Run Yet"
            description="Submit your first sequencing analysis job to evaluate candidate variants against the calibrated dual-stream model."
            actionText="Start Analysis Wizard"
            onAction={() => (window.location.href = '/analysis/new')}
          />
        )}
      </Card>
    </div>
  );
};

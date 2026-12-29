import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  History,
  FileText,
  ListFilter,
  Trash2,
  XCircle,
  RefreshCw,
  Search,
} from 'lucide-react';
import { Card } from '../components/Card';
import { Badge } from '../components/Badge';
import { Button } from '../components/Button';
import { LoadingIndicator } from '../components/LoadingIndicator';
import { EmptyState } from '../components/EmptyState';
import { PageTransition } from '../components/MotionPrimitives';
import { api } from '../services/api';
import { AnalysisJob } from '../types';

const DEFAULT_JOB_ID = 'seqc2-hcc1395-chr21-test200';
const DEFAULT_DATASET_LABEL = 'SEQC2 HCC1395 chr21 evaluation (200 candidates)';

export const AnalysisHistory: React.FC = () => {
  const [jobs, setJobs] = useState<AnalysisJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  const fetchJobs = () => {
    setLoading(true);
    api
      .listAnalyses()
      .then((data) => setJobs(data.jobs || []))
      .catch(() => {})
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    fetchJobs();
  }, []);

  const handleCancel = async (id: string) => {
    if (confirm(`Cancel running job ${id}?`)) {
      try {
        await api.cancelAnalysis(id);
        fetchJobs();
      } catch (err: any) {
        alert(err?.response?.data?.error || 'Failed to cancel job');
      }
    }
  };

  const handleDelete = async (id: string) => {
    if (confirm(`Delete analysis job ${id} and its stored results?`)) {
      try {
        await api.deleteAnalysis(id);
        fetchJobs();
      } catch (err: any) {
        alert(err?.response?.data?.error || 'Failed to delete job');
      }
    }
  };

  const filtered = jobs.filter((j) => {
    const label = j.id === DEFAULT_JOB_ID ? DEFAULT_DATASET_LABEL : j.config?.dataset_name || j.id;
    const matchesSearch =
      j.id.toLowerCase().includes(search.toLowerCase()) ||
      label.toLowerCase().includes(search.toLowerCase());
    const matchesStatus = statusFilter === 'all' || j.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  return (
    <PageTransition className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            Analysis History
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Persistent SQLite job log and stored evaluations.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={fetchJobs} icon={<RefreshCw className="w-3.5 h-3.5" />}>
            Refresh
          </Button>
          <Link to="/analysis/new">
            <Button variant="primary" size="sm">New Analysis</Button>
          </Link>
        </div>
      </div>

      <Card>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 mb-4 border-b border-slate-100 dark:border-slate-800">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
            <input
              type="text"
              placeholder="Search by Job ID or dataset..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full text-xs pl-9 pr-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700"
            />
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-500 font-medium">Status:</span>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="text-xs rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5"
            >
              <option value="all">All</option>
              <option value="completed">Completed</option>
              <option value="running">Running</option>
              <option value="queued">Queued</option>
              <option value="failed">Failed</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>
        </div>

        {loading ? (
          <LoadingIndicator message="Loading jobs..." />
        ) : filtered.length > 0 ? (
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
                  <th className="py-2.5 px-3">Created</th>
                  <th className="py-2.5 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filtered.map((job) => {
                  const isDefault = job.id === DEFAULT_JOB_ID;
                  return (
                    <tr key={job.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-3 font-mono font-medium text-slate-900 dark:text-slate-100">
                        {job.id}
                      </td>
                      <td className="py-3 px-3 font-medium text-slate-800 dark:text-slate-200">
                        {isDefault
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
                              : job.status === 'cancelled'
                              ? 'neutral'
                              : 'primary'
                          }
                          size="sm"
                        >
                          {job.status.toUpperCase()}
                        </Badge>
                      </td>
                      <td className="py-3 px-3 font-mono">{job.summary?.total_candidates ?? '-'}</td>
                      <td className="py-3 px-3 font-mono font-semibold text-clinical-600 dark:text-clinical-400">
                        {job.summary?.retained_calls ?? '-'}
                      </td>
                      <td className="py-3 px-3 text-slate-500 dark:text-slate-400">
                        {new Date(job.created_at).toLocaleString()}
                      </td>
                      <td className="py-3 px-3 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <Link to={`/results?tab=variants&jobId=${job.id}`}>
                            <Button variant="outline" size="sm" icon={<ListFilter className="w-3.5 h-3.5" />}>
                              Results
                            </Button>
                          </Link>
                          <Link to={`/reports?jobId=${job.id}`}>
                            <Button variant="ghost" size="sm" icon={<FileText className="w-3.5 h-3.5" />}>
                              Report
                            </Button>
                          </Link>
                          {job.status === 'running' && (
                            <Button
                              variant="danger"
                              size="sm"
                              onClick={() => handleCancel(job.id)}
                              icon={<XCircle className="w-3.5 h-3.5" />}
                            >
                              Cancel
                            </Button>
                          )}
                          {!isDefault && (
                            <Button
                              variant="danger"
                              size="sm"
                              onClick={() => handleDelete(job.id)}
                              icon={<Trash2 className="w-3.5 h-3.5" />}
                              aria-label={`Delete job ${job.id}`}
                            >
                              Delete
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState icon={<History className="w-6 h-6 text-slate-400" />} title="No Jobs Found" description="Adjust filters or run a new analysis." />
        )}
      </Card>
    </PageTransition>
  );
};

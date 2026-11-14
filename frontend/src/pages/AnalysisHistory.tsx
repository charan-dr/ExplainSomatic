import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  History,
  FileText,
  ListFilter,
  XCircle,
  RefreshCw,
  Search,
  ExternalLink,
} from 'lucide-react';
import { Card } from '../components/Card';
import { Badge } from '../components/Badge';
import { Button } from '../components/Button';
import { LoadingIndicator } from '../components/LoadingIndicator';
import { EmptyState } from '../components/EmptyState';
import { api } from '../services/api';
import { AnalysisJob } from '../types';

export const AnalysisHistory: React.FC = () => {
  const [jobs, setJobs] = useState<AnalysisJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  const fetchJobs = () => {
    setLoading(true);
    api.listAnalyses()
      .then((data) => setJobs(data.jobs))
      .catch((err) => console.error(err))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    fetchJobs();
  }, []);

  const handleCancel = async (id: string) => {
    if (confirm(`Are you sure you want to cancel analysis job ${id}?`)) {
      try {
        await api.cancelAnalysis(id);
        fetchJobs();
      } catch (err: any) {
        alert(err?.response?.data?.error || 'Failed to cancel job');
      }
    }
  };

  const filtered = jobs.filter((j) => {
    const matchesSearch = j.id.toLowerCase().includes(search.toLowerCase()) ||
      (j.stage && j.stage.toLowerCase().includes(search.toLowerCase()));
    const matchesStatus = statusFilter === 'all' || j.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Analysis History</h1>
          <p className="text-sm text-slate-500 mt-1">
            Browse and review persistent somatic analysis jobs recorded in SQLite metadata.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={fetchJobs} icon={<RefreshCw className="w-3.5 h-3.5" />}>
            Refresh
          </Button>
          <Link to="/analysis/new">
            <Button variant="primary" size="sm">
              New Analysis
            </Button>
          </Link>
        </div>
      </div>

      <Card>
        {/* Filters bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 mb-4 border-b border-slate-100">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
            <input
              type="text"
              placeholder="Search by Job ID or stage..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full text-xs pl-9 pr-3 py-2 rounded-lg border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-clinical-500"
            />
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-500 font-medium">Status:</span>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="text-xs rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-slate-700 focus:outline-none focus:ring-2 focus:ring-clinical-500"
            >
              <option value="all">All Statuses</option>
              <option value="completed">Completed</option>
              <option value="running">Running</option>
              <option value="queued">Queued</option>
              <option value="failed">Failed</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>
        </div>

        {loading ? (
          <LoadingIndicator message="Loading analysis history..." />
        ) : filtered.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 font-medium">
                  <th className="py-2.5 px-3">Job ID</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Stage</th>
                  <th className="py-2.5 px-3">Progress</th>
                  <th className="py-2.5 px-3">Candidates</th>
                  <th className="py-2.5 px-3">Retained Calls</th>
                  <th className="py-2.5 px-3">Created</th>
                  <th className="py-2.5 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((job) => (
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
                            : job.status === 'cancelled'
                            ? 'neutral'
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
                    <td className="py-3 px-3 font-mono text-slate-600">
                      {Math.round(job.progress_percent)}%
                    </td>
                    <td className="py-3 px-3 font-mono text-slate-600">
                      {job.summary?.total_candidates ?? '-'}
                    </td>
                    <td className="py-3 px-3 font-mono font-semibold text-clinical-600">
                      {job.summary?.retained_calls ?? '-'}
                    </td>
                    <td className="py-3 px-3 text-slate-500">
                      {new Date(job.created_at).toLocaleString()}
                    </td>
                    <td className="py-3 px-3 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <Link to={`/results?jobId=${job.id}`}>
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
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            icon={<History className="w-6 h-6 text-slate-400" />}
            title="No Matching Analyses Found"
            description="Submit an analysis or adjust your filters above."
          />
        )}
      </Card>
    </div>
  );
};

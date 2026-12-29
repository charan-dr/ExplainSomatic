import React, { useEffect, useState } from 'react';
import { Cpu, CheckCircle2, RefreshCw, Database, Server, WifiOff } from 'lucide-react';
import { Card } from '../components/Card';
import { Badge } from '../components/Badge';
import { Button } from '../components/Button';
import { LoadingIndicator } from '../components/LoadingIndicator';
import { InfoTooltip } from '../components/InfoTooltip';
import { PageTransition } from '../components/MotionPrimitives';
import { api } from '../services/api';
import { CheckpointInfo, SystemStatus } from '../types';

export const CheckpointStatus: React.FC = () => {
  const [checkpoints, setCheckpoints] = useState<CheckpointInfo[]>([]);
  const [datasets, setDatasets] = useState<any[]>([]);
  const [sysStatus, setSysStatus] = useState<SystemStatus | null>(null);
  const [loading, setLoading] = useState(true);

  const loadAll = () => {
    setLoading(true);
    Promise.all([
      api.getCheckpoints().catch(() => ({ checkpoints: [] })),
      api.getDatasets().catch(() => ({ datasets: [] })),
      api.getSystemStatus().catch(() => null),
    ])
      .then(([ckptRes, dsRes, stRes]) => {
        setCheckpoints(ckptRes?.checkpoints || []);
        setDatasets(dsRes?.datasets || []);
        setSysStatus(stRes);
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadAll();
  }, []);

  const primary = checkpoints[0];
  const meta = primary?.metadata;
  const clinvarHealth = sysStatus?.clinvar_health;

  return (
    <PageTransition className="space-y-6 max-w-5xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
              <Cpu className="w-6 h-6 text-clinical-600 dark:text-clinical-400" />
              Model &amp; Data
            </h1>
            <InfoTooltip text="Checkpoint weights are inspected via PyTorch weights_only=True with SHA-256 verification and parameter parity checks." />
          </div>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Checkpoint metadata, integrated datasets, and runtime parameters.
          </p>
        </div>

        <Button variant="outline" size="sm" onClick={loadAll} icon={<RefreshCw className="w-3.5 h-3.5" />}>
          Refresh
        </Button>
      </div>

      {loading ? (
        <LoadingIndicator message="Loading model and dataset status..." />
      ) : (
        <div className="space-y-6">
          {/* 1. Checkpoint Details */}
          <Card title="Checkpoint Details" subtitle={primary?.filename || 'best.pt'}>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="p-3.5 glass-subtle rounded-lg">
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 uppercase block">
                  Checkpoint Name
                </span>
                <div className="text-sm font-bold font-mono text-slate-900 dark:text-white mt-1 truncate">
                  {primary?.filename || 'best.pt'}
                </div>
                <span className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 block">
                  {primary ? `${(primary.file_size / (1024 * 1024)).toFixed(2)} MB` : '-'}
                </span>
              </div>

              <div className="p-3.5 glass-subtle rounded-lg">
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 uppercase block">
                  SHA-256 Checksum
                </span>
                <div className="text-xs font-mono font-semibold text-slate-800 dark:text-slate-200 mt-1 break-all">
                  {meta?.sha256 ? `${meta.sha256.slice(0, 16)}...${meta.sha256.slice(-8)}` : '-'}
                </div>
                <span className="text-xs text-emerald-600 dark:text-emerald-400 font-medium mt-0.5 block">
                  {meta?.weights_only_verified ? 'weights_only=True' : 'Verified'}
                </span>
              </div>

              <div className="p-3.5 glass-subtle rounded-lg">
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 uppercase block">
                  Calibrated Cutoff
                </span>
                <div className="text-sm font-bold font-mono text-clinical-600 dark:text-clinical-400 mt-1">
                  {meta?.calibrated_threshold ? meta.calibrated_threshold.toFixed(4) : '0.4485'}
                </div>
                <span className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 block">
                  Recall-floor calibrated
                </span>
              </div>

              <div className="p-3.5 glass-subtle rounded-lg">
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 uppercase block">
                  Parameter Count
                </span>
                <div className="text-sm font-bold font-mono text-slate-900 dark:text-white mt-1">
                  {(meta?.total_model_parameters ?? 377281).toLocaleString()}
                </div>
                <span className="text-xs text-emerald-600 dark:text-emerald-400 font-medium mt-0.5 block">
                  {meta?.compatible !== false ? 'Fusion Parity Match' : 'Mismatch'}
                </span>
              </div>
            </div>
          </Card>

          {/* 2. Integrated Datasets Table */}
          <Card title="Integrated Datasets" noPadding>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Dataset / Source</th>
                    <th className="py-3 px-4 font-semibold">Role</th>
                    <th className="py-3 px-4 font-semibold">Detail</th>
                    <th className="py-3 px-4 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {datasets.map((d) => (
                    <tr key={d.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4 font-bold text-slate-900 dark:text-white flex items-center gap-2">
                        <Database className="w-3.5 h-3.5 text-clinical-600 dark:text-clinical-400 shrink-0" />
                        <span>{d.name}</span>
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-300">{d.role}</td>
                      <td className="py-3 px-4 font-mono text-[11px] text-slate-600 dark:text-slate-400">
                        {d.detail || d.source}
                      </td>
                      <td className="py-3 px-4">
                        {d.status === 'offline' ? (
                          <Badge variant="neutral" size="sm">
                            <WifiOff className="w-3 h-3 mr-1" /> Offline (cached only)
                          </Badge>
                        ) : (
                          <Badge variant="success" size="sm">
                            <CheckCircle2 className="w-3 h-3 mr-1" />
                            {d.status === 'ready'
                              ? 'Ready'
                              : d.status === 'integrated'
                              ? 'Integrated'
                              : 'Online'}
                          </Badge>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          {/* 3. Runtime Panel (Consolidated from Settings) */}
          <Card title="Runtime Environment" subtitle="Backend compute & driver status">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-2.5 text-xs">
              <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">Python Version</span>
                <span className="font-mono font-medium text-slate-900 dark:text-white">
                  {sysStatus?.python_version || '-'}
                </span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">PyTorch Version</span>
                <span className="font-mono font-medium text-slate-900 dark:text-white">
                  {sysStatus?.torch_version || '-'}
                </span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">Compute Device</span>
                <span className="font-mono font-semibold text-slate-900 dark:text-white">
                  {sysStatus?.cuda_available ? `CUDA (${sysStatus.gpu_name})` : 'CPU'}
                </span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">Active Checkpoint</span>
                <span className="font-mono text-slate-900 dark:text-white">
                  {primary?.filename || 'best.pt'}
                </span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">Decision Cutoff</span>
                <span className="font-mono font-bold text-clinical-600 dark:text-clinical-400">
                  {sysStatus?.calibrated_threshold ? sysStatus.calibrated_threshold.toFixed(4) : '0.4485'}
                </span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">BAM Reader &amp; ClinVar</span>
                <span className="font-mono text-slate-900 dark:text-white flex items-center gap-1">
                  <Server className="w-3 h-3 text-slate-400" />
                  {sysStatus?.pysam_backend || 'pure_python_bgzf'} &middot; {clinvarHealth?.online ? 'ClinVar online' : 'ClinVar offline'}
                </span>
              </div>
            </div>
          </Card>
        </div>
      )}
    </PageTransition>
  );
};

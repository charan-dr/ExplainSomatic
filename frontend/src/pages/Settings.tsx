import React, { useEffect, useState } from 'react';
import {
  Settings as SettingsIcon,
  Server,
  Cpu,
  Database,
  CheckCircle2,
  RefreshCw,
  Sliders,
} from 'lucide-react';
import { Card } from '../components/Card';
import { Badge } from '../components/Badge';
import { Button } from '../components/Button';
import { api } from '../services/api';
import { SystemStatus } from '../types';

export const Settings: React.FC = () => {
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [apiHealth, setApiHealth] = useState<string>('checking');

  const checkStatus = () => {
    setLoading(true);
    Promise.all([
      api.getSystemStatus().then(setStatus).catch(() => setStatus(null)),
      api.getHealth().then((h) => setApiHealth(h.status)).catch(() => setApiHealth('disconnected')),
    ]).finally(() => setLoading(false));
  };

  useEffect(() => {
    checkStatus();
  }, []);

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight flex items-center gap-2">
            <SettingsIcon className="w-6 h-6 text-clinical-600" />
            Platform Configuration &amp; Settings
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Environment parameters, compute backend runtime, and connection diagnostics.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={checkStatus} icon={<RefreshCw className="w-3.5 h-3.5" />}>
          Refresh
        </Button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* API Backend Diagnostics */}
        <Card title="Flask REST API Runtime" subtitle="Server connectivity & environment">
          <div className="space-y-3 text-xs">
            <div className="flex justify-between py-1.5 border-b border-slate-100">
              <span className="text-slate-500">API Health:</span>
              <Badge variant={apiHealth === 'healthy' ? 'success' : 'danger'} size="sm">
                {apiHealth.toUpperCase()}
              </Badge>
            </div>
            <div className="flex justify-between py-1.5 border-b border-slate-100">
              <span className="text-slate-500">Python Version:</span>
              <span className="font-mono font-medium text-slate-800">{status?.python_version || '-'}</span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-slate-100">
              <span className="text-slate-500">PyTorch Version:</span>
              <span className="font-mono font-medium text-slate-800">{status?.torch_version || '-'}</span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-slate-100">
              <span className="text-slate-500">Host OS:</span>
              <span className="font-medium text-slate-800">{status?.platform || '-'}</span>
            </div>
            <div className="flex justify-between py-1.5">
              <span className="text-slate-500">Pysam Driver:</span>
              <Badge variant={status?.pysam_native ? 'success' : 'neutral'} size="sm">
                {status?.pysam_backend || 'pure_python_compat'}
              </Badge>
            </div>
          </div>
        </Card>

        {/* Inference Runtime Parameters */}
        <Card title="Inference & Execution Parameters" subtitle="Dual-stream model execution settings">
          <div className="space-y-3 text-xs">
            <div className="flex justify-between py-1.5 border-b border-slate-100">
              <span className="text-slate-500">Device Accelerator:</span>
              <span className="font-semibold text-slate-800">
                {status?.cuda_available ? `CUDA (${status.gpu_name})` : 'CPU (Multi-thread)'}
              </span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-slate-100">
              <span className="text-slate-500">Active Checkpoint:</span>
              <span className="font-mono text-slate-800 truncate max-w-[200px]" title={status?.checkpoint_path}>
                {status?.checkpoint_path ? status.checkpoint_path.split('\\').pop() : 'best.pt'}
              </span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-slate-100">
              <span className="text-slate-500">Calibrated Decision Cutoff:</span>
              <span className="font-mono font-bold text-clinical-600">
                {status?.calibrated_threshold ? status.calibrated_threshold.toFixed(4) : '0.4485'}
              </span>
            </div>
            <div className="flex justify-between py-1.5">
              <span className="text-slate-500">Database Engine:</span>
              <span className="font-medium text-slate-800">SQLite 3 (WAL mode)</span>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
};

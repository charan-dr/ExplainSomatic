import React, { useEffect, useState } from 'react';
import { Menu, Plus, Activity, ShieldCheck, AlertCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '../components/Button';
import { Badge } from '../components/Badge';
import { api } from '../services/api';
import { SystemStatus } from '../types';

export const Navbar: React.FC<{ onMenuToggle: () => void }> = ({ onMenuToggle }) => {
  const [status, setStatus] = useState<SystemStatus | null>(null);

  useEffect(() => {
    api.getSystemStatus().then(setStatus).catch(() => setStatus(null));
  }, []);

  return (
    <header className="h-16 bg-white border-b border-slate-200 sticky top-0 z-30 flex items-center justify-between px-4 sm:px-8">
      <div className="flex items-center gap-4">
        <button
          onClick={onMenuToggle}
          className="lg:hidden p-2 text-slate-500 hover:text-slate-800 rounded-lg hover:bg-slate-100"
        >
          <Menu className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-3">
          <Badge variant="primary" size="sm" className="hidden sm:inline-flex">
            Clinical AI Research Platform
          </Badge>
          <span className="text-xs text-slate-400 hidden md:inline">|</span>
          <span className="text-xs text-slate-600 hidden md:inline font-mono">
            Build: GRCh38 / GRCh37
          </span>
        </div>
      </div>

      <div className="flex items-center gap-3">
        {status ? (
          <div className="hidden sm:flex items-center gap-2 text-xs text-slate-600 bg-slate-50 px-3 py-1.5 rounded-full border border-slate-200">
            <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block animate-pulse" />
            <span>Dual-Stream Checkpoint Ready</span>
          </div>
        ) : (
          <div className="hidden sm:flex items-center gap-2 text-xs text-amber-700 bg-amber-50 px-3 py-1.5 rounded-full border border-amber-200">
            <span className="w-2 h-2 rounded-full bg-amber-500 inline-block" />
            <span>Connecting to Backend...</span>
          </div>
        )}

        <Link to="/analysis/new">
          <Button variant="primary" size="sm" icon={<Plus className="w-4 h-4" />}>
            New Analysis
          </Button>
        </Link>
      </div>
    </header>
  );
};

import React from 'react';
import { NavLink } from 'react-router-dom';
import {
  LayoutDashboard,
  PlusCircle,
  Dna,
  FileText,
  History,
  Layers,
  ShieldCheck,
} from 'lucide-react';
import { cn } from '../components/Card';

const NAV_ITEMS = [
  { name: 'Dashboard', path: '/', icon: LayoutDashboard },
  { name: 'New Analysis', path: '/analysis/new', icon: PlusCircle },
  { name: 'Results', path: '/results', icon: Dna },
  { name: 'Reports', path: '/reports', icon: FileText },
  { name: 'History', path: '/history', icon: History },
  { name: 'Model & Data', path: '/models', icon: Layers },
];

export const Sidebar: React.FC = () => {
  return (
    <aside className="w-60 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-r border-slate-200 dark:border-slate-800 flex flex-col h-screen sticky top-0 shrink-0 transition-colors">
      <div className="p-5 border-b border-slate-100 dark:border-slate-800">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-clinical-600 to-tealAccent-500 flex items-center justify-center text-white font-bold shadow-sm">
            ES
          </div>
          <div>
            <h1 className="text-base font-bold text-slate-900 dark:text-white tracking-tight leading-none">
              ExplainSomatic
            </h1>
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mt-1">
              Somatic Calling &amp; XAI
            </p>
          </div>
        </div>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.path}
              to={item.path}
              end={item.path === '/'}
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all',
                  isActive
                    ? 'bg-gradient-to-r from-clinical-50 to-tealAccent-50/70 dark:from-clinical-950/70 dark:to-tealAccent-950/40 text-clinical-700 dark:text-clinical-300 border border-clinical-200/70 dark:border-clinical-800/70 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100/80 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100'
                )
              }
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{item.name}</span>
            </NavLink>
          );
        })}
      </nav>

      <div className="p-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60">
        <div className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300">
          <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">SEQC2 chr21 &middot; best.pt</p>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              gnomAD v4 cached &middot; Threshold 0.4485
            </p>
          </div>
        </div>
      </div>
    </aside>
  );
};

import React from 'react';
import { NavLink } from 'react-router-dom';
import {
  LayoutDashboard,
  PlusCircle,
  History,
  ListFilter,
  Eye,
  Sparkles,
  Lock,
  Tag,
  FileText,
  Cpu,
  Database,
  Settings as SettingsIcon,
  Activity,
} from 'lucide-react';

const NAV_ITEMS = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/analysis/new', label: 'New Analysis', icon: PlusCircle },
  { to: '/history', label: 'Analysis History', icon: History },
  { to: '/results', label: 'Variant Results', icon: ListFilter },
  { to: '/explainability', label: 'Explainability', icon: Sparkles },
  { to: '/objective2', label: 'Objective 2 — Reserved', icon: Lock, badge: 'Reserved' },
  { to: '/annotation', label: 'Variant Annotation', icon: Tag },
  { to: '/reports', label: 'Reports', icon: FileText },
  { to: '/models', label: 'Model & Checkpoint', icon: Cpu },
  { to: '/dataset', label: 'Dataset Information', icon: Database },
  { to: '/settings', label: 'Settings', icon: SettingsIcon },
];

export const Sidebar: React.FC<{ isOpen: boolean; onClose: () => void }> = ({
  isOpen,
  onClose,
}) => {
  return (
    <>
      {/* Mobile overlay */}
      {isOpen && (
        <div
          className="fixed inset-0 bg-slate-900/40 z-40 lg:hidden"
          onClick={onClose}
        />
      )}

      <aside
        className={`fixed top-0 bottom-0 left-0 w-64 bg-white border-r border-slate-200 z-50 flex flex-col transition-transform duration-200 lg:translate-x-0 ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Brand Header */}
        <div className="h-16 flex items-center px-6 border-b border-slate-100 gap-3">
          <div className="w-8 h-8 rounded-lg bg-clinical-600 flex items-center justify-center text-white shadow-sm">
            <Activity className="w-5 h-5" />
          </div>
          <div>
            <div className="text-base font-bold tracking-tight text-slate-900 leading-none">
              ExplainSomatic
            </div>
            <div className="text-[11px] font-medium text-slate-400 mt-1">
              Genomic AI Platform
            </div>
          </div>
        </div>

        {/* Navigation list */}
        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={onClose}
                className={({ isActive }) =>
                  `flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                    isActive
                      ? 'bg-clinical-50 text-clinical-700 font-semibold'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                  }`
                }
              >
                <div className="flex items-center gap-3">
                  <Icon className="w-4 h-4 shrink-0 text-slate-400 group-hover:text-slate-600" />
                  <span>{item.label}</span>
                </div>
                {item.badge && (
                  <span className="text-[10px] uppercase font-bold tracking-wider px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 border border-slate-200">
                    {item.badge}
                  </span>
                )}
              </NavLink>
            );
          })}
        </nav>

        {/* System Footnote */}
        <div className="p-4 border-t border-slate-100 bg-slate-50/70">
          <div className="flex items-center justify-between text-[11px] text-slate-500 mb-1">
            <span>Dual-Stream Model:</span>
            <span className="font-semibold text-emerald-600">Verified</span>
          </div>
          <div className="flex items-center justify-between text-[11px] text-slate-500">
            <span>Calibrated Cutoff:</span>
            <span className="font-mono font-medium text-slate-700">0.4485</span>
          </div>
        </div>
      </aside>
    </>
  );
};

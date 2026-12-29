import React, { useEffect, useState } from 'react';
import { Cpu, Sun, Moon, Search, Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api } from '../services/api';
import { useTheme } from '../components/MotionPrimitives';

interface NavbarProps {
  onOpenSearch?: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({ onOpenSearch }) => {
  const { theme, toggleTheme } = useTheme();
  const [sysInfo, setSysInfo] = useState<{ compute: string; has_ckpt: boolean }>({
    compute: 'CPU',
    has_ckpt: false,
  });

  useEffect(() => {
    api
      .getSystemStatus()
      .then((res) => {
        setSysInfo({
          compute: res.gpu_name || (res.cuda_available ? 'CUDA' : 'CPU'),
          has_ckpt: res.checkpoint_available,
        });
      })
      .catch(() => {});
  }, []);

  return (
    <header className="h-16 bg-white/85 dark:bg-slate-900/85 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800 px-6 flex items-center justify-between sticky top-0 z-30 transition-colors">
      <div className="flex items-center gap-3">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full bg-amber-50 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/70">
          <Sparkles className="w-3 h-3" />
          Research Use Only
        </span>

        <div className="hidden md:flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 px-3 py-1 rounded-full border border-slate-200 dark:border-slate-700">
          <Cpu className="w-3.5 h-3.5 text-clinical-600 dark:text-clinical-400" />
          <span>{sysInfo.compute}</span>
          <span className="text-slate-300 dark:text-slate-600">|</span>
          <span
            className={
              sysInfo.has_ckpt
                ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                : 'text-rose-700 dark:text-rose-400 font-semibold'
            }
          >
            {sysInfo.has_ckpt ? 'best.pt Ready (0.4485)' : 'Checkpoint Missing'}
          </span>
        </div>
      </div>

      <div className="flex items-center gap-2.5">
        {onOpenSearch && (
          <button
            type="button"
            onClick={onOpenSearch}
            className="hidden sm:flex items-center gap-2.5 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-200 transition-colors"
            title="Quick search variants & pages (Ctrl+K)"
          >
            <Search className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
            <span>Search variants...</span>
            <kbd className="px-1.5 py-0.5 text-[10px] font-mono bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded text-slate-500 dark:text-slate-400">
              Ctrl K
            </kbd>
          </button>
        )}

        <button
          type="button"
          onClick={toggleTheme}
          aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
          title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
          className="p-2 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 border border-transparent hover:border-slate-200 dark:hover:border-slate-700 transition-colors"
        >
          {theme === 'dark' ? (
            <Sun className="w-4 h-4 text-amber-400" />
          ) : (
            <Moon className="w-4 h-4 text-slate-600" />
          )}
        </button>

        <Link
          to="/analysis/new"
          className="bg-gradient-to-r from-clinical-600 to-tealAccent-600 hover:from-clinical-700 hover:to-tealAccent-700 text-white text-sm font-medium px-4 py-1.5 rounded-lg transition-all shadow-sm"
        >
          New Analysis
        </Link>
      </div>
    </header>
  );
};

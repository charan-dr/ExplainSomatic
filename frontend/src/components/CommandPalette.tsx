import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  Search,
  Dna,
  Activity,
  Filter,
  Eye,
  FileText,
  Layers,
  LayoutDashboard,
  PlusCircle,
  History,
  Tag,
  X,
  ArrowRight,
} from 'lucide-react';
import { api } from '../services/api';
import { VariantResult } from '../types';
import { Badge } from './Badge';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
}

const DEFAULT_JOB_ID = 'seqc2-hcc1395-chr21-test200';

const QUICK_ROUTES = [
  { label: 'Dashboard', path: '/', hint: 'SEQC2 metrics & 8-stage pipeline', icon: LayoutDashboard },
  { label: 'New Analysis', path: '/analysis/new', hint: 'Upload BAM/FASTA or run mini demo BAM', icon: PlusCircle },
  { label: 'Results — Variants', path: '/results?tab=variants', hint: '200 chr21 candidate SNVs & drawer', icon: Dna },
  { label: 'Results — Explainability', path: '/results?tab=explainability', hint: 'Grad-CAM 64x21 & 301-bp attention', icon: Eye },
  { label: 'Results — Annotation', path: '/results?tab=annotation', hint: 'ClinVar & gnomAD AF table', icon: Tag },
  { label: 'Results — Population Filter', path: '/results?tab=population', hint: 'gnomAD v4 SAS & global AF slider', icon: Filter },
  { label: 'Reports', path: '/reports', hint: 'HTML clinical research report', icon: FileText },
  { label: 'History', path: '/history', hint: 'Saved analysis jobs in SQLite', icon: History },
  { label: 'Model & Data', path: '/models', hint: 'Checkpoint SHA, datasets & runtime', icon: Layers },
];

export const CommandPalette: React.FC<CommandPaletteProps> = ({ open, onClose }) => {
  const navigate = useNavigate();
  const prefersReduced = useReducedMotion();
  const [query, setQuery] = useState('');
  const [variants, setVariants] = useState<VariantResult[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open || variants.length > 0) return;
    let active = true;
    setLoading(true);
    api
      .getVariants(DEFAULT_JOB_ID, { limit: 250 })
      .then((res) => {
        if (active && res?.items) setVariants(res.items);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, variants.length]);

  useEffect(() => {
    if (!open) setQuery('');
  }, [open]);

  const filteredRoutes = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return QUICK_ROUTES;
    return QUICK_ROUTES.filter(
      (r) => r.label.toLowerCase().includes(q) || r.hint.toLowerCase().includes(q)
    );
  }, [query]);

  const filteredVariants = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = variants.filter((v) => {
      if (!q) return Boolean(v.is_variant_call);
      return (
        v.variant_key.toLowerCase().includes(q) ||
        String(v.pos_1based).includes(q) ||
        (q.includes('call') && Boolean(v.is_variant_call)) ||
        (q.includes('low') && Boolean(v.is_low_vaf)) ||
        (q === 'tp' && v.truth_label === 1 && Boolean(v.is_variant_call))
      );
    });
    return list.slice(0, 8);
  }, [variants, query]);

  const go = (path: string) => {
    navigate(path);
    onClose();
  };

  const buildVariantUrl = (v: VariantResult) =>
    `/results?tab=variants&jobId=${encodeURIComponent(DEFAULT_JOB_ID)}&key=${encodeURIComponent(
      v.variant_key
    )}`;

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4"
          role="dialog"
          aria-modal="true"
          aria-label="Quick search command palette"
        >
          <motion.div
            initial={prefersReduced ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-slate-900/50 dark:bg-black/70 backdrop-blur-sm"
          />

          <motion.div
            initial={prefersReduced ? false : { opacity: 0, scale: 0.97, y: -8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: -8 }}
            transition={{ duration: prefersReduced ? 0 : 0.16 }}
            className="relative w-full max-w-2xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden"
          >
            <div className="flex items-center gap-3 px-4 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <Search className="w-5 h-5 text-clinical-600 dark:text-clinical-400 shrink-0" />
              <input
                type="text"
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') onClose();
                  if (e.key === 'Enter' && filteredVariants.length > 0) {
                    go(buildVariantUrl(filteredVariants[0]));
                  } else if (e.key === 'Enter' && filteredRoutes.length > 0) {
                    go(filteredRoutes[0].path);
                  }
                }}
                placeholder="Search locus (e.g. 41028394), 'low', 'call', or jump to a page..."
                className="w-full bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={onClose}
                className="p-1 rounded-md text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Close search"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="max-h-[60vh] overflow-y-auto p-3 space-y-4">
              {filteredVariants.length > 0 && (
                <div>
                  <div className="px-2 pb-1.5 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                    <span>SEQC2 HCC1395 chr21 Candidates</span>
                    {loading && <span>Loading...</span>}
                  </div>
                  <div className="space-y-1">
                    {filteredVariants.map((v) => (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => go(buildVariantUrl(v))}
                        className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-left hover:bg-clinical-50 dark:hover:bg-slate-800/80 transition-colors group"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <Activity className="w-4 h-4 text-clinical-600 dark:text-clinical-400 shrink-0" />
                          <span className="font-mono text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                            {v.variant_key}
                          </span>
                          <Badge variant={v.is_variant_call ? 'primary' : 'neutral'} size="sm">
                            {v.is_variant_call ? 'CALL' : 'NON-VAR'}
                          </Badge>
                          {v.truth_label === 1 && (
                            <Badge variant="success" size="sm">
                              TP
                            </Badge>
                          )}
                        </div>
                        <div className="flex items-center gap-3 text-xs font-mono text-slate-500 dark:text-slate-400 shrink-0">
                          <span>VAF {(v.vaf * 100).toFixed(1)}%</span>
                          <span>P={v.probability.toFixed(3)}</span>
                          <ArrowRight className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 transition-opacity text-clinical-600 dark:text-clinical-400" />
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {filteredRoutes.length > 0 && (
                <div>
                  <div className="px-2 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                    Navigation
                  </div>
                  <div className="space-y-1">
                    {filteredRoutes.map((item) => {
                      const Icon = item.icon;
                      return (
                        <button
                          key={item.path}
                          type="button"
                          onClick={() => go(item.path)}
                          className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-left hover:bg-slate-100 dark:hover:bg-slate-800/80 transition-colors group"
                        >
                          <div className="flex items-center gap-3">
                            <Icon className="w-4 h-4 text-slate-500 dark:text-slate-400 group-hover:text-clinical-600 dark:group-hover:text-clinical-400" />
                            <div>
                              <div className="text-sm font-medium text-slate-800 dark:text-slate-200">
                                {item.label}
                              </div>
                              <div className="text-xs text-slate-500 dark:text-slate-400">
                                {item.hint}
                              </div>
                            </div>
                          </div>
                          <ArrowRight className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 transition-opacity text-clinical-600 dark:text-clinical-400" />
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <div className="px-4 py-2 bg-slate-50 dark:bg-slate-950/70 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
              <span>Enter to open top match &middot; Esc to close</span>
              <span className="font-mono">Ctrl+K / &#8984;K</span>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};

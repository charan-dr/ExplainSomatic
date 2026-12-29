import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
  CheckCircle2,
  Circle,
  Loader2,
  XCircle,
  FileSearch,
  Crosshair,
  Grid,
  Cpu,
  Flame,
  Sparkles,
  Tags,
  FileText,
} from 'lucide-react';
import { JobStageHistory } from '../types';

export interface PipelineFlowStep {
  id: string;
  label: string;
  sublabel: string;
  icon: React.ComponentType<{ className?: string }>;
}

export const PIPELINE_FLOW_STEPS: PipelineFlowStep[] = [
  { id: 'reads', label: 'Reads', sublabel: 'Indexed BAM', icon: FileSearch },
  { id: 'candidates', label: 'Candidates', sublabel: 'candidate_generation', icon: Crosshair },
  { id: 'tensors', label: 'Tensors', sublabel: '64×21 + 301bp', icon: Grid },
  { id: 'model', label: 'Model', sublabel: 'CNN + Transformer', icon: Cpu },
  { id: 'gradcam', label: 'Grad-CAM', sublabel: '64×21 Attribution', icon: Flame },
  { id: 'attention', label: 'Attention', sublabel: 'Top-5 Offsets', icon: Sparkles },
  { id: 'annotation', label: 'Annotation', sublabel: 'gnomAD / ClinVar', icon: Tags },
  { id: 'report', label: 'Report', sublabel: 'MD / HTML / JSON', icon: FileText },
];

interface PipelineFlowDiagramProps {
  activeIndex: number;
  completedCount?: number;
  isRunning?: boolean;
  onSelectStep?: (idx: number) => void;
}

export const PipelineFlowDiagram: React.FC<PipelineFlowDiagramProps> = ({
  activeIndex,
  completedCount = 8,
  isRunning = false,
  onSelectStep,
}) => {
  const prefersReduced = useReducedMotion();

  return (
    <div className="w-full overflow-x-auto pb-2">
      <div className="min-w-[740px] flex items-center justify-between gap-1.5 px-1 py-2">
        {PIPELINE_FLOW_STEPS.map((step, idx) => {
          const Icon = step.icon;
          const isCompleted = idx < completedCount && !(isRunning && idx === activeIndex);
          const isActive = idx === activeIndex;

          return (
            <React.Fragment key={step.id}>
              <motion.button
                type="button"
                onClick={() => onSelectStep?.(idx)}
                whileHover={prefersReduced || !onSelectStep ? undefined : { y: -2 }}
                className={`relative flex flex-col items-center text-center px-2.5 py-2.5 rounded-xl border transition-all min-w-[82px] ${
                  isActive
                    ? 'bg-gradient-to-b from-clinical-50 to-tealAccent-50 dark:from-clinical-950/90 dark:to-tealAccent-950/80 border-clinical-500 dark:border-clinical-400 text-clinical-700 dark:text-clinical-200 shadow-md'
                    : isCompleted
                    ? 'bg-emerald-50/70 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/70 text-emerald-700 dark:text-emerald-300'
                    : 'bg-slate-50/80 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700/70 text-slate-500 dark:text-slate-400'
                }`}
              >
                {isActive && !prefersReduced && (
                  <motion.span
                    aria-hidden="true"
                    className="absolute inset-0 rounded-xl border-2 border-tealAccent-400/70 pointer-events-none"
                    animate={{ opacity: [0.25, 0.9, 0.25], scale: [1, 1.03, 1] }}
                    transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}
                  />
                )}
                <div
                  className={`w-7 h-7 rounded-lg flex items-center justify-center mb-1.5 ${
                    isActive
                      ? 'bg-clinical-600 text-white shadow-sm'
                      : isCompleted
                      ? 'bg-emerald-600/15 dark:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400'
                      : 'bg-slate-200/70 dark:bg-slate-700/70 text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                </div>
                <span className="text-[11px] font-bold leading-tight">{step.label}</span>
                <span className="text-[9px] opacity-75 mt-0.5 leading-tight truncate max-w-[78px]">
                  {step.sublabel}
                </span>
              </motion.button>

              {idx < PIPELINE_FLOW_STEPS.length - 1 && (
                <div className="flex-1 h-0.5 bg-slate-200 dark:bg-slate-700 relative overflow-hidden min-w-[14px] rounded-full">
                  <motion.div
                    initial={prefersReduced ? false : { scaleX: 0 }}
                    animate={{ scaleX: idx < completedCount || idx < activeIndex ? 1 : 0 }}
                    transition={{ duration: prefersReduced ? 0 : 0.35, delay: idx * 0.04 }}
                    style={{ originX: 0 }}
                    className="absolute inset-0 bg-gradient-to-r from-clinical-500 to-tealAccent-500"
                  />
                </div>
              )}
            </React.Fragment>
          );
        })}
      </div>
    </div>
  );
};

interface StageProgressProps {
  currentStage: string;
  status: string;
  stagesHistory: JobStageHistory[];
  progressPercent: number;
}

const ORDERED_STAGES = [
  'Initializing pipeline',
  'Reading alignment inputs',
  'Generating candidate sites',
  'Extracting pileup and sequence tensors',
  'Running Objective 1 dual-stream inference',
  'Computing Grad-CAM and attention explanations',
  'Running annotations',
  'Building final clinical report',
];

export const StageProgress: React.FC<StageProgressProps> = ({
  currentStage,
  status,
  stagesHistory,
  progressPercent,
}) => {
  const prefersReduced = useReducedMotion();
  const completedStages = new Set(stagesHistory.map((s) => s.stage));
  const rawIdx = ORDERED_STAGES.findIndex(
    (s) => s.toLowerCase() === (currentStage || '').toLowerCase()
  );
  const activeFlowIndex =
    status === 'completed' ? 7 : rawIdx >= 0 ? rawIdx : Math.min(7, stagesHistory.length);

  return (
    <div className="glass-card rounded-xl p-6 space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Analysis Pipeline Progress
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Active stage: <span className="font-medium text-clinical-600 dark:text-clinical-400">{currentStage}</span>
          </p>
        </div>
        <div className="text-right">
          <span className="text-2xl font-bold font-mono text-clinical-600 dark:text-clinical-400">
            {Math.round(progressPercent)}%
          </span>
        </div>
      </div>

      {/* Animated Architecture Flow */}
      <PipelineFlowDiagram
        activeIndex={activeFlowIndex}
        completedCount={status === 'completed' ? 8 : Math.max(completedStages.size, rawIdx)}
        isRunning={status === 'running' || status === 'queued'}
      />

      {/* Smooth Framer Motion Progress Bar */}
      <div className="w-full bg-slate-100 dark:bg-slate-800 h-2.5 rounded-full overflow-hidden">
        <motion.div
          initial={prefersReduced ? false : { width: 0 }}
          animate={{ width: `${Math.min(100, Math.max(0, progressPercent))}%` }}
          transition={{ duration: prefersReduced ? 0 : 0.45, ease: [0.22, 1, 0.36, 1] }}
          className={`h-full rounded-full ${
            status === 'failed'
              ? 'bg-rose-500'
              : status === 'completed'
              ? 'bg-gradient-to-r from-emerald-500 to-tealAccent-500'
              : 'bg-gradient-to-r from-clinical-500 to-tealAccent-500'
          }`}
        />
      </div>

      {/* 8-Stage Timeline */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
        {ORDERED_STAGES.map((stageName, idx) => {
          const hist = stagesHistory.find((h) => h.stage === stageName);
          const isCompleted = completedStages.has(stageName) && stageName !== currentStage;
          const isCurrent = stageName === currentStage && status === 'running';
          const isFailed = stageName === currentStage && status === 'failed';
          const isDone =
            (status === 'completed' && (completedStages.has(stageName) || idx < ORDERED_STAGES.length)) ||
            isCompleted;

          return (
            <div
              key={stageName}
              className={`flex items-start gap-3 p-3 rounded-lg border text-xs transition-colors ${
                isFailed
                  ? 'bg-rose-50/70 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200'
                  : isCurrent
                  ? 'bg-clinical-50/70 dark:bg-clinical-950/40 border-clinical-300 dark:border-clinical-700 text-clinical-900 dark:text-clinical-100 shadow-sm'
                  : isDone
                  ? 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200'
                  : 'bg-white/70 dark:bg-slate-900/40 border-slate-100 dark:border-slate-800 text-slate-400 dark:text-slate-500'
              }`}
            >
              <div className="mt-0.5 shrink-0">
                {isFailed ? (
                  <XCircle className="w-4 h-4 text-rose-600" />
                ) : isCurrent ? (
                  <Loader2 className="w-4 h-4 text-clinical-600 dark:text-clinical-400 animate-spin" />
                ) : isDone ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <Circle className="w-4 h-4 text-slate-300 dark:text-slate-600" />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <div className="font-semibold flex items-center justify-between gap-2">
                  <span className="truncate">
                    {idx + 1}. {stageName}
                  </span>
                  {hist?.duration_seconds !== null && hist?.duration_seconds !== undefined && (
                    <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 shrink-0">
                      {hist.duration_seconds.toFixed(1)}s
                    </span>
                  )}
                </div>
                {hist?.message && (
                  <p className="text-[11px] opacity-80 truncate mt-0.5">{hist.message}</p>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

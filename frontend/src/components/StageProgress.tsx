import React from 'react';
import { CheckCircle2, Clock, AlertCircle, XCircle, ArrowRight } from 'lucide-react';
import { JobStageHistory } from '../types';

interface StageProgressProps {
  currentStage: string;
  status: string;
  stagesHistory?: JobStageHistory[];
  progressPercent?: number;
}

const ALL_STAGES = [
  'Validating inputs',
  'Generating candidates',
  'Extracting features',
  'Loading model',
  'Running inference',
  'Generating explanations',
  'Annotating variants',
  'Generating report',
];

export const StageProgress: React.FC<StageProgressProps> = ({
  currentStage,
  status,
  stagesHistory = [],
  progressPercent = 0,
}) => {
  const isFailed = status === 'failed';
  const isCancelled = status === 'cancelled';
  const isCompleted = status === 'completed';

  const currentIdx = ALL_STAGES.indexOf(currentStage);

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
      <div className="flex items-center justify-between mb-4">
        <div>
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">Pipeline Execution Progress</span>
          <h4 className="text-base font-bold text-slate-900 flex items-center gap-2 mt-0.5">
            {isCompleted ? (
              <span className="text-emerald-600 flex items-center gap-1.5"><CheckCircle2 className="w-5 h-5" /> Completed</span>
            ) : isFailed ? (
              <span className="text-rose-600 flex items-center gap-1.5"><AlertCircle className="w-5 h-5" /> Failed</span>
            ) : isCancelled ? (
              <span className="text-slate-500 flex items-center gap-1.5"><XCircle className="w-5 h-5" /> Cancelled</span>
            ) : (
              <span className="text-clinical-600 flex items-center gap-1.5"><Clock className="w-5 h-5 animate-spin" /> {currentStage}</span>
            )}
          </h4>
        </div>
        <div className="text-right">
          <span className="text-2xl font-bold font-mono text-slate-800">{Math.round(progressPercent)}%</span>
        </div>
      </div>

      {/* Progress Bar */}
      <div className="w-full bg-slate-100 rounded-full h-2 mb-6 overflow-hidden">
        <div
          className={`h-full transition-all duration-500 ${
            isFailed ? 'bg-rose-500' : isCompleted ? 'bg-emerald-500' : 'bg-clinical-500'
          }`}
          style={{ width: `${Math.max(progressPercent, 5)}%` }}
        />
      </div>

      {/* Stage Steps */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
        {ALL_STAGES.map((stage, idx) => {
          let stageStatus: 'done' | 'active' | 'pending' | 'failed' = 'pending';
          if (isCompleted || idx < currentIdx) {
            stageStatus = 'done';
          } else if (idx === currentIdx) {
            stageStatus = isFailed ? 'failed' : 'active';
          }

          return (
            <div
              key={stage}
              className={`p-2.5 rounded-lg border text-center transition-all ${
                stageStatus === 'done'
                  ? 'bg-emerald-50/50 border-emerald-200 text-emerald-800'
                  : stageStatus === 'active'
                  ? 'bg-clinical-50 border-clinical-300 text-clinical-900 shadow-xs'
                  : stageStatus === 'failed'
                  ? 'bg-rose-50 border-rose-200 text-rose-800'
                  : 'bg-slate-50 border-slate-200 text-slate-400 opacity-60'
              }`}
            >
              <div className="text-[10px] font-mono font-bold mb-1">
                STEP {idx + 1}
              </div>
              <div className="text-xs font-semibold leading-tight line-clamp-2">
                {stage}
              </div>
            </div>
          );
        })}
      </div>

      {/* Real Stage History Log */}
      {stagesHistory.length > 0 && (
        <div className="mt-5 pt-4 border-t border-slate-100">
          <h5 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">Stage Timeline</h5>
          <div className="space-y-1.5 max-h-32 overflow-y-auto pr-2">
            {stagesHistory.slice().reverse().map((h, i) => (
              <div key={i} className="text-xs flex items-center justify-between text-slate-600 bg-slate-50 px-3 py-1.5 rounded">
                <span className="font-medium text-slate-800">{h.stage}: <span className="text-slate-500 font-normal">{h.message}</span></span>
                <span className="text-[11px] font-mono text-slate-400">{new Date(h.timestamp).toLocaleTimeString()}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

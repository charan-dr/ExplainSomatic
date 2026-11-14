import React, { useEffect, useState } from 'react';
import {
  Lock,
  Clock,
  ShieldAlert,
  Sliders,
  Database,
  BarChart3,
  Dna,
  FileQuestion,
  Info,
} from 'lucide-react';
import { Card } from '../components/Card';
import { Badge } from '../components/Badge';
import { Button } from '../components/Button';
import { api } from '../services/api';
import { Objective2Status } from '../types';

export const Objective2Workspace: React.FC = () => {
  const [status, setStatus] = useState<Objective2Status | null>(null);

  useEffect(() => {
    api.getObjective2Status().then(setStatus).catch(() => null);
  }, []);

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      {/* Header Banner */}
      <div className="bg-slate-900 text-white rounded-2xl p-6 shadow-sm border border-slate-800">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-2">
              <Badge variant="warning" size="sm">
                Status: Not Configured
              </Badge>
              <Badge variant="neutral" size="sm" className="bg-slate-800 text-slate-300 border-slate-700">
                Reserved Architecture
              </Badge>
            </div>
            <h1 className="text-2xl font-bold tracking-tight">
              Objective 2 — Reserved Integration
            </h1>
            <p className="text-sm text-slate-400 mt-1 max-w-2xl">
              Dedicated architectural space reserved for tumour-only somatic mutation calling, sub-5% low-VAF candidate recovery, and gnomAD South Asian population frequency filtering.
            </p>
          </div>
          <div className="w-12 h-12 rounded-xl bg-slate-800 flex items-center justify-center text-amber-400 border border-slate-700 shrink-0">
            <Lock className="w-6 h-6" />
          </div>
        </div>
      </div>

      {/* Truthful Status Information */}
      <div className="p-4 bg-amber-50/70 border border-amber-200 rounded-xl text-xs text-amber-900 flex items-start gap-3">
        <Info className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
        <div>
          <h4 className="font-bold text-amber-950 mb-0.5">Implementation Notice:</h4>
          <p className="text-amber-800 leading-relaxed">
            The actual model implementation and trained weights for Objective 2 are awaited from the research team. In accordance with the system specification, this interface does not present fabricated predictions, simulated weights, or synthetic accuracy metrics. When the model is delivered, it will connect directly through <code>backend/app/services/objective2_adapter.py</code> without redesigning the platform.
          </p>
        </div>
      </div>

      {/* Planned Feature Blueprint */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <Card title="Planned Capabilities" subtitle="Awaiting implementation">
          <ul className="space-y-2.5 text-xs text-slate-600">
            {status?.planned_features ? (
              status.planned_features.map((f, i) => (
                <li key={i} className="flex items-center gap-2">
                  <div className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                  <span>{f}</span>
                </li>
              ))
            ) : (
              <>
                <li className="flex items-center gap-2">
                  <div className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                  <span>Tumour-only pileup filtering (without matched-normal BAM)</span>
                </li>
                <li className="flex items-center gap-2">
                  <div className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                  <span>gnomAD South Asian population frequency filtering</span>
                </li>
                <li className="flex items-center gap-2">
                  <div className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                  <span>Sub-5% VAF somatic candidate recovery</span>
                </li>
                <li className="flex items-center gap-2">
                  <div className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                  <span>VAF-aware focal loss optimization (5x weighting)</span>
                </li>
              </>
            )}
          </ul>
        </Card>

        <Card title="Known Scientific Gaps" subtitle="Documented research blockers">
          <ul className="space-y-2.5 text-xs text-slate-600">
            {status?.known_gaps ? (
              status.known_gaps.map((g, i) => (
                <li key={i} className="flex items-start gap-2">
                  <div className="w-1.5 h-1.5 rounded-full bg-rose-400 mt-1 shrink-0" />
                  <span>{g}</span>
                </li>
              ))
            ) : (
              <>
                <li className="flex items-start gap-2">
                  <div className="w-1.5 h-1.5 rounded-full bg-rose-400 mt-1 shrink-0" />
                  <span>gnomAD South Asian filter not yet integrated into repository.</span>
                </li>
                <li className="flex items-start gap-2">
                  <div className="w-1.5 h-1.5 rounded-full bg-rose-400 mt-1 shrink-0" />
                  <span>Low-VAF is unmeasurable on chr21 alone (0 true positive low-VAF validation variants). Requires chr20 or multi-chromosome training.</span>
                </li>
                <li className="flex items-start gap-2">
                  <div className="w-1.5 h-1.5 rounded-full bg-rose-400 mt-1 shrink-0" />
                  <span>Tumour-only model checkpoint not yet supplied.</span>
                </li>
              </>
            )}
          </ul>
        </Card>
      </div>

      {/* Reserved Interface Placeholders */}
      <div className="space-y-4">
        <h3 className="text-sm font-bold uppercase tracking-wider text-slate-500">
          Reserved Interface Layout (Ready for Plugin)
        </h3>

        {/* Reserved Configuration */}
        <Card title="Future Configuration Panel" subtitle="Disabled until adapter activation">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 opacity-50 pointer-events-none">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                gnomAD AF Filtering Cutoff
              </label>
              <input
                type="number"
                disabled
                value="0.001"
                className="w-full text-xs rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-slate-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Sub-5% VAF Loss Multiplier
              </label>
              <input
                type="number"
                disabled
                value="5.0"
                className="w-full text-xs rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-slate-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Target Ancestry Population
              </label>
              <select
                disabled
                className="w-full text-xs rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-slate-500"
              >
                <option>South Asian (SAS - gnomAD v4)</option>
              </select>
            </div>
          </div>
        </Card>

        {/* Reserved Results Placeholder */}
        <Card title="Reserved Results & Low-VAF Attribution Charts" subtitle="Will display tumour-only metrics upon model integration">
          <div className="p-12 text-center border-2 border-dashed border-slate-200 rounded-xl bg-slate-50/50">
            <FileQuestion className="w-8 h-8 text-slate-400 mx-auto mb-2" />
            <h4 className="text-sm font-semibold text-slate-800">Awaiting Objective 2 Model Integration</h4>
            <p className="text-xs text-slate-500 max-w-md mx-auto mt-1">
              Once the tumour-only model weights and gnomAD filter are added, low-VAF candidate recovery curves, matched-normal ablation scores, and population frequency filters will render here automatically.
            </p>
          </div>
        </Card>
      </div>
    </div>
  );
};

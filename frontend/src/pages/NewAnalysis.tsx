import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  UploadCloud,
  FileCheck,
  Play,
  Settings as SettingsIcon,
  ShieldAlert,
  ArrowRight,
  Database,
} from 'lucide-react';
import { Card } from '../components/Card';
import { Button } from '../components/Button';
import { Badge } from '../components/Badge';
import { StageProgress } from '../components/StageProgress';
import { api } from '../services/api';
import { AnalysisJob, JobStageHistory } from '../types';

export const NewAnalysis: React.FC = () => {
  const navigate = useNavigate();

  // Form states
  const [bamFile, setBamFile] = useState<File | null>(null);
  const [fastaFile, setFastaFile] = useState<File | null>(null);
  const [bedFile, setBedFile] = useState<File | null>(null);

  const [genomeBuild, setGenomeBuild] = useState<'GRCh38' | 'GRCh37'>('GRCh38');
  const [threshold, setThreshold] = useState<number>(0.4485);
  const [maxCandidates, setMaxCandidates] = useState<number>(20);
  const [device, setDevice] = useState<'cpu' | 'cuda'>('cpu');

  // Execution states
  const [submitting, setSubmitting] = useState(false);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [activeJob, setActiveJob] = useState<AnalysisJob | null>(null);
  const [stagesHistory, setStagesHistory] = useState<JobStageHistory[]>([]);
  const [error, setError] = useState<string | null>(null);

  // Poll active job status
  useEffect(() => {
    if (!activeJobId) return;

    const interval = setInterval(async () => {
      try {
        const data = await api.getAnalysis(activeJobId);
        setActiveJob(data.job);
        setStagesHistory(data.stages || []);

        if (data.job.status === 'completed' || data.job.status === 'failed') {
          clearInterval(interval);
        }
      } catch (err: any) {
        console.error('Polling error', err);
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [activeJobId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);

    const formData = new FormData();
    if (bamFile) formData.append('bam_file', bamFile);
    if (fastaFile) formData.append('fasta_file', fastaFile);
    if (bedFile) formData.append('bed_file', bedFile);

    formData.append('genome_build', genomeBuild);
    formData.append('decision_threshold', threshold.toString());
    formData.append('max_candidates', maxCandidates.toString());
    formData.append('device', device);

    try {
      const resp = await api.submitAnalysis(formData);
      setActiveJobId(resp.job_id);
      setActiveJob({
        id: resp.job_id,
        status: 'queued',
        stage: 'Queued',
        progress_percent: 0,
        current_step: 0,
        total_steps: 8,
        created_at: new Date().toISOString(),
        started_at: null,
        completed_at: null,
        error_message: null,
      });
    } catch (err: any) {
      setError(err?.response?.data?.error || err.message || 'Failed to submit analysis');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">New Somatic Analysis</h1>
        <p className="text-sm text-slate-500 mt-1">
          Upload sequencing alignments, validate inputs, and run calibrated dual-stream somatic mutation inference.
        </p>
      </div>

      {activeJobId && activeJob && (
        <div className="space-y-4">
          <StageProgress
            currentStage={activeJob.stage}
            status={activeJob.status}
            stagesHistory={stagesHistory}
            progressPercent={activeJob.progress_percent}
          />

          {activeJob.status === 'completed' && (
            <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center justify-between">
              <div>
                <h4 className="text-sm font-bold text-emerald-900">Analysis Finished Successfully!</h4>
                <p className="text-xs text-emerald-700 mt-0.5">
                  Processed {activeJob.summary?.total_candidates} candidates &bull; {activeJob.summary?.retained_calls} retained variant calls.
                </p>
              </div>
              <Button
                variant="primary"
                size="sm"
                onClick={() => navigate(`/results?jobId=${activeJob.id}`)}
                icon={<ArrowRight className="w-4 h-4" />}
              >
                Review Variant Results
              </Button>
            </div>
          )}

          {activeJob.status === 'failed' && (
            <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl">
              <h4 className="text-sm font-bold text-rose-900">Analysis Failed</h4>
              <p className="text-xs text-rose-700 font-mono mt-1">{activeJob.error_message}</p>
            </div>
          )}
        </div>
      )}

      {(!activeJobId || activeJob?.status === 'completed' || activeJob?.status === 'failed') && (
        <form onSubmit={handleSubmit} className="space-y-6">
          {error && (
            <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 font-medium">
              {error}
            </div>
          )}

          {/* Section 1: Sequencing Input Files */}
          <Card
            title="1. Sequencing Input Files"
            subtitle="Select tumour BAM alignment, reference FASTA, and candidate regions"
          >
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* BAM Upload */}
              <div className="border border-slate-200 rounded-lg p-4 bg-slate-50/50">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-bold text-slate-800">Tumour BAM Alignment</span>
                  <Badge variant="primary" size="sm">Indexed</Badge>
                </div>
                <input
                  type="file"
                  accept=".bam,.sam"
                  id="bam-upload"
                  className="hidden"
                  onChange={(e) => setBamFile(e.target.files?.[0] || null)}
                />
                <label
                  htmlFor="bam-upload"
                  className="flex flex-col items-center justify-center border-2 border-dashed border-slate-300 rounded-md p-4 cursor-pointer hover:bg-slate-100 transition-colors"
                >
                  <UploadCloud className="w-6 h-6 text-slate-400 mb-1" />
                  <span className="text-xs font-medium text-slate-700 text-center truncate max-w-full">
                    {bamFile ? bamFile.name : 'Choose BAM File'}
                  </span>
                  <span className="text-[10px] text-slate-400 mt-0.5">
                    {bamFile ? `${(bamFile.size / 1024 / 1024).toFixed(1)} MB` : '.bam or .sam'}
                  </span>
                </label>
              </div>

              {/* Reference FASTA Upload */}
              <div className="border border-slate-200 rounded-lg p-4 bg-slate-50/50">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-bold text-slate-800">Reference Genome FASTA</span>
                  <Badge variant="neutral" size="sm">Optional</Badge>
                </div>
                <input
                  type="file"
                  accept=".fa,.fasta,.fna"
                  id="fasta-upload"
                  className="hidden"
                  onChange={(e) => setFastaFile(e.target.files?.[0] || null)}
                />
                <label
                  htmlFor="fasta-upload"
                  className="flex flex-col items-center justify-center border-2 border-dashed border-slate-300 rounded-md p-4 cursor-pointer hover:bg-slate-100 transition-colors"
                >
                  <UploadCloud className="w-6 h-6 text-slate-400 mb-1" />
                  <span className="text-xs font-medium text-slate-700 text-center truncate max-w-full">
                    {fastaFile ? fastaFile.name : 'Choose FASTA File'}
                  </span>
                  <span className="text-[10px] text-slate-400 mt-0.5">
                    {fastaFile ? `${(fastaFile.size / 1024 / 1024).toFixed(1)} MB` : '.fa, .fasta'}
                  </span>
                </label>
              </div>

              {/* Candidate BED Upload */}
              <div className="border border-slate-200 rounded-lg p-4 bg-slate-50/50">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-bold text-slate-800">Candidate Sites BED/TSV</span>
                  <Badge variant="neutral" size="sm">Optional</Badge>
                </div>
                <input
                  type="file"
                  accept=".bed,.tsv,.txt"
                  id="bed-upload"
                  className="hidden"
                  onChange={(e) => setBedFile(e.target.files?.[0] || null)}
                />
                <label
                  htmlFor="bed-upload"
                  className="flex flex-col items-center justify-center border-2 border-dashed border-slate-300 rounded-md p-4 cursor-pointer hover:bg-slate-100 transition-colors"
                >
                  <UploadCloud className="w-6 h-6 text-slate-400 mb-1" />
                  <span className="text-xs font-medium text-slate-700 text-center truncate max-w-full">
                    {bedFile ? bedFile.name : 'Choose BED/TSV File'}
                  </span>
                  <span className="text-[10px] text-slate-400 mt-0.5">
                    {bedFile ? `${(bedFile.size / 1024).toFixed(1)} KB` : 'Output of candidate_gen'}
                  </span>
                </label>
              </div>
            </div>

            <div className="mt-4 p-3 bg-clinical-50 border border-clinical-200 rounded-lg text-xs text-clinical-900 flex items-start gap-2">
              <Database className="w-4 h-4 text-clinical-600 shrink-0 mt-0.5" />
              <div>
                <strong>Demonstration & Testing Mode:</strong> If you do not have a full sequencing BAM or FASTA file on hand, submitting without custom files will automatically run the analysis on the verified chr21 benchmark candidate sites.
              </div>
            </div>
          </Card>

          {/* Section 2: Model & Pipeline Configuration */}
          <Card
            title="2. Model & Pipeline Configuration"
            subtitle="Calibrated decision parameters from best.pt"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Reference Genome Build
                </label>
                <select
                  value={genomeBuild}
                  onChange={(e) => setGenomeBuild(e.target.value as any)}
                  className="w-full text-xs rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-800 focus:outline-none focus:ring-2 focus:ring-clinical-500"
                >
                  <option value="GRCh38">GRCh38 / hg38 (Default)</option>
                  <option value="GRCh37">GRCh37 / hg19</option>
                </select>
                <span className="text-[11px] text-slate-400 mt-1 block">Affects ClinVar chrpos matching</span>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Decision Threshold Cutoff
                </label>
                <input
                  type="number"
                  step="0.0001"
                  min="0.0"
                  max="1.0"
                  value={threshold}
                  onChange={(e) => setThreshold(parseFloat(e.target.value))}
                  className="w-full text-xs font-mono rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-800 focus:outline-none focus:ring-2 focus:ring-clinical-500"
                />
                <span className="text-[11px] text-emerald-600 mt-1 block">Calibrated: 0.4485 (Recall &ge; 50%)</span>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Candidate Loci Limit
                </label>
                <input
                  type="number"
                  min="1"
                  max="500"
                  value={maxCandidates}
                  onChange={(e) => setMaxCandidates(parseInt(e.target.value) || 10)}
                  className="w-full text-xs font-mono rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-800 focus:outline-none focus:ring-2 focus:ring-clinical-500"
                />
                <span className="text-[11px] text-slate-400 mt-1 block">Max sites for full explainability</span>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Compute Device
                </label>
                <select
                  value={device}
                  onChange={(e) => setDevice(e.target.value as any)}
                  className="w-full text-xs rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-800 focus:outline-none focus:ring-2 focus:ring-clinical-500"
                >
                  <option value="cpu">CPU (Standard Inference)</option>
                  <option value="cuda">CUDA GPU (If Available)</option>
                </select>
                <span className="text-[11px] text-slate-400 mt-1 block">Safe CPU fallback configured</span>
              </div>
            </div>
          </Card>

          {/* Submission Action */}
          <div className="flex items-center justify-end gap-3 pt-2">
            <Button
              type="submit"
              variant="primary"
              size="lg"
              loading={submitting}
              icon={<Play className="w-4 h-4 fill-current" />}
            >
              Start Somatic Analysis
            </Button>
          </div>
        </form>
      )}
    </div>
  );
};

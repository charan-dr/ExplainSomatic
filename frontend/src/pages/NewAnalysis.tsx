import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { UploadCloud, Play, ArrowRight, ChevronDown, ChevronRight, Sparkles } from 'lucide-react';
import { Card } from '../components/Card';
import { Button } from '../components/Button';
import { Badge } from '../components/Badge';
import { StageProgress } from '../components/StageProgress';
import { BamDataViewer, BamSummary } from '../components/BamDataViewer';
import { PageTransition } from '../components/MotionPrimitives';
import { api } from '../services/api';
import { AnalysisJob, JobStageHistory } from '../types';

export const NewAnalysis: React.FC = () => {
  const navigate = useNavigate();

  const [bamFile, setBamFile] = useState<File | null>(null);
  const [fastaFile, setFastaFile] = useState<File | null>(null);
  const [bedFile, setBedFile] = useState<File | null>(null);

  const [genomeBuild, setGenomeBuild] = useState<'GRCh38' | 'GRCh37'>('GRCh38');
  const [threshold, setThreshold] = useState<number>(0.4485);
  const [maxCandidates, setMaxCandidates] = useState<number>(200);
  const [device, setDevice] = useState<'cpu' | 'cuda'>('cpu');

  const [bamPreview, setBamPreview] = useState<BamSummary | null>(null);
  const [previewExpanded, setPreviewExpanded] = useState(false);
  const [loadingExample, setLoadingExample] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [activeJob, setActiveJob] = useState<AnalysisJob | null>(null);
  const [stagesHistory, setStagesHistory] = useState<JobStageHistory[]>([]);
  const [error, setError] = useState<string | null>(null);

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
      } catch {
        // Keep polling cleanly
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [activeJobId]);

  const handleBamFileChange = async (file: File | null) => {
    setBamFile(file);
    setPreviewExpanded(false);
    if (!file) {
      setBamPreview(null);
      return;
    }
    try {
      const fd = new FormData();
      fd.append('bam_file', file);
      const res = await api.inspectBamFile(fd);
      if (res?.summary) setBamPreview(res.summary);
    } catch {
      setBamPreview(null);
    }
  };

  const handleLoadExampleBam = async () => {
    setLoadingExample(true);
    setError(null);
    try {
      const [bamResp, faResp, infoResp] = await Promise.all([
        fetch(api.getDemoBamDownloadUrl('bam')),
        fetch(api.getDemoBamDownloadUrl('fasta')),
        api.getDemoBamInfo(),
      ]);
      const bamBlob = await bamResp.blob();
      const faBlob = await faResp.blob();
      const exampleBam = new File([bamBlob], infoResp?.bam_filename || 'demo_chr21_mini.bam', {
        type: 'application/octet-stream',
      });
      const exampleFa = new File([faBlob], infoResp?.fasta_filename || 'demo_chr21_mini.fa', {
        type: 'text/plain',
      });
      setBamFile(exampleBam);
      setFastaFile(exampleFa);
      if (infoResp?.summary) setBamPreview(infoResp.summary);
      setPreviewExpanded(false);
    } catch (err: any) {
      setError(err?.message || 'Failed to load example BAM');
    } finally {
      setLoadingExample(false);
    }
  };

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
    <PageTransition className="space-y-6 max-w-5xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            New Somatic Analysis
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Upload tumour BAM, FASTA, BED or load example BAM.
          </p>
        </div>

        <button
          type="button"
          onClick={handleLoadExampleBam}
          disabled={loadingExample}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-clinical-700 dark:text-clinical-300 bg-clinical-50 dark:bg-clinical-950/60 hover:bg-clinical-100 dark:hover:bg-clinical-900/70 border border-clinical-200 dark:border-clinical-800 px-3 py-1.5 rounded-lg transition-colors self-start sm:self-center"
        >
          <Sparkles className="w-3.5 h-3.5" />
          {loadingExample ? 'Loading...' : 'Load example BAM'}
        </button>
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
            <div className="p-4 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl flex items-center justify-between">
              <div>
                <h4 className="text-sm font-bold text-emerald-900 dark:text-emerald-200">Analysis Finished</h4>
                <p className="text-xs text-emerald-700 dark:text-emerald-300 mt-0.5">
                  {activeJob.summary?.total_candidates} candidates &bull; {activeJob.summary?.retained_calls} calls
                </p>
              </div>
              <Button
                variant="primary"
                size="sm"
                onClick={() => navigate(`/results?tab=variants&jobId=${activeJob.id}`)}
                icon={<ArrowRight className="w-4 h-4" />}
              >
                Open Results
              </Button>
            </div>
          )}

          {activeJob.status === 'failed' && (
            <div className="p-4 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl">
              <h4 className="text-sm font-bold text-rose-900 dark:text-rose-200">Analysis Failed</h4>
              <p className="text-xs text-rose-700 dark:text-rose-300 font-mono mt-1">{activeJob.error_message}</p>
            </div>
          )}
        </div>
      )}

      {(!activeJobId || activeJob?.status === 'completed' || activeJob?.status === 'failed') && (
        <form onSubmit={handleSubmit} className="space-y-5">
          {error && (
            <div className="p-4 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl text-xs text-rose-800 dark:text-rose-200 font-medium">
              {error}
            </div>
          )}

          {/* Section 1: Sequencing Input Files */}
          <Card title="1. Sequencing Inputs">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* BAM Upload */}
              <div className="glass-subtle rounded-lg p-4">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-100">Tumour BAM</span>
                  <Badge variant="primary" size="sm">Required</Badge>
                </div>
                <input
                  type="file"
                  accept=".bam,.cram"
                  id="bam-upload"
                  className="hidden"
                  onChange={(e) => handleBamFileChange(e.target.files?.[0] || null)}
                />
                <label
                  htmlFor="bam-upload"
                  className="flex flex-col items-center justify-center border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-md p-4 cursor-pointer hover:bg-slate-100/70 dark:hover:bg-slate-800/70 transition-colors"
                >
                  <UploadCloud className="w-6 h-6 text-slate-400 mb-1" />
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-200 text-center truncate max-w-full">
                    {bamFile ? bamFile.name : 'Choose BAM File'}
                  </span>
                  <span className="text-[10px] text-slate-400 mt-0.5">
                    {bamFile ? `${(bamFile.size / 1024).toFixed(1)} KB` : '.bam or .cram'}
                  </span>
                </label>
              </div>

              {/* Reference FASTA Upload */}
              <div className="glass-subtle rounded-lg p-4">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-100">Reference FASTA</span>
                  <Badge variant="primary" size="sm">Required</Badge>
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
                  className="flex flex-col items-center justify-center border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-md p-4 cursor-pointer hover:bg-slate-100/70 dark:hover:bg-slate-800/70 transition-colors"
                >
                  <UploadCloud className="w-6 h-6 text-slate-400 mb-1" />
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-200 text-center truncate max-w-full">
                    {fastaFile ? fastaFile.name : 'Choose FASTA File'}
                  </span>
                  <span className="text-[10px] text-slate-400 mt-0.5">
                    {fastaFile ? `${(fastaFile.size / 1024).toFixed(1)} KB` : '.fa, .fasta'}
                  </span>
                </label>
              </div>

              {/* Candidate BED Upload */}
              <div className="glass-subtle rounded-lg p-4">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-100">Candidate BED</span>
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
                  className="flex flex-col items-center justify-center border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-md p-4 cursor-pointer hover:bg-slate-100/70 dark:hover:bg-slate-800/70 transition-colors"
                >
                  <UploadCloud className="w-6 h-6 text-slate-400 mb-1" />
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-200 text-center truncate max-w-full">
                    {bedFile ? bedFile.name : 'Choose BED/TSV'}
                  </span>
                  <span className="text-[10px] text-slate-400 mt-0.5">
                    {bedFile ? `${(bedFile.size / 1024).toFixed(1)} KB` : '.bed or .tsv'}
                  </span>
                </label>
              </div>
            </div>

            {/* Collapsed Alignment Preview shown ONLY after BAM is selected */}
            {bamFile && bamPreview && (
              <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setPreviewExpanded((v) => !v)}
                  className="flex items-center gap-2 text-xs font-semibold text-clinical-700 dark:text-clinical-400 hover:underline"
                >
                  {previewExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                  Alignment Preview ({bamPreview.filename} &middot; {bamPreview.total_alignments} reads)
                </button>
                {previewExpanded && <BamDataViewer summary={bamPreview} />}
              </div>
            )}
          </Card>

          {/* Section 2: Model & Pipeline Settings Row */}
          <Card title="2. Pipeline Configuration">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Reference Build
                </label>
                <select
                  value={genomeBuild}
                  onChange={(e) => setGenomeBuild(e.target.value as any)}
                  className="w-full text-xs rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2"
                >
                  <option value="GRCh38">GRCh38 / hg38</option>
                  <option value="GRCh37">GRCh37 / hg19</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Decision Cutoff
                </label>
                <input
                  type="number"
                  step="0.0001"
                  min="0.0"
                  max="1.0"
                  value={threshold}
                  onChange={(e) => setThreshold(parseFloat(e.target.value))}
                  className="w-full text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Candidate Limit
                </label>
                <input
                  type="number"
                  min="1"
                  max="500"
                  value={maxCandidates}
                  onChange={(e) => setMaxCandidates(parseInt(e.target.value, 10) || 200)}
                  className="w-full text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Compute Device
                </label>
                <select
                  value={device}
                  onChange={(e) => setDevice(e.target.value as any)}
                  className="w-full text-xs rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2"
                >
                  <option value="cpu">CPU</option>
                  <option value="cuda">CUDA GPU</option>
                </select>
              </div>
            </div>
          </Card>

          <div className="flex items-center justify-end gap-3 pt-1">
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
    </PageTransition>
  );
};

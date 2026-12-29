import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { FileText, Download, Printer } from 'lucide-react';
import { Card } from '../components/Card';
import { Button } from '../components/Button';
import { LoadingIndicator } from '../components/LoadingIndicator';
import { EmptyState } from '../components/EmptyState';
import { PageTransition } from '../components/MotionPrimitives';
import { api } from '../services/api';
import { AnalysisJob } from '../types';

const DEFAULT_JOB_ID = 'seqc2-hcc1395-chr21-test200';
const DEFAULT_DATASET_LABEL = 'SEQC2 HCC1395 chr21 evaluation (200 candidates)';

export const Reports: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialJobId = searchParams.get('jobId') || DEFAULT_JOB_ID;

  const [jobs, setJobs] = useState<AnalysisJob[]>([]);
  const [selectedJobId, setSelectedJobId] = useState<string>(initialJobId);
  const [reportHtml, setReportHtml] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    api.listAnalyses().then((res) => {
      const list = res.jobs || [];
      setJobs(list);
      if (!list.some((j) => j.id === selectedJobId)) {
        const def = list.find((j) => j.id === DEFAULT_JOB_ID);
        setSelectedJobId(def ? def.id : list[0]?.id || '');
      }
    });
  }, []);

  useEffect(() => {
    if (!selectedJobId) return;
    setLoading(true);
    api
      .getJobReportHtml(selectedJobId)
      .then(setReportHtml)
      .catch(() => setReportHtml(null))
      .finally(() => setLoading(false));
  }, [selectedJobId]);

  const handlePrint = () => {
    const iframe = document.getElementById('report-iframe') as HTMLIFrameElement;
    if (iframe && iframe.contentWindow) {
      iframe.contentWindow.print();
    }
  };

  return (
    <PageTransition className="space-y-5 max-w-6xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
            <FileText className="w-6 h-6 text-clinical-600 dark:text-clinical-400" />
            Clinical Reports
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Self-contained HTML research report preview and export.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={selectedJobId}
            onChange={(e) => {
              setSelectedJobId(e.target.value);
              setSearchParams({ jobId: e.target.value });
            }}
            className="text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-clinical-500"
          >
            {jobs.map((j) => (
              <option key={j.id} value={j.id}>
                {j.id === DEFAULT_JOB_ID ? DEFAULT_DATASET_LABEL : j.config?.dataset_name || j.id}
              </option>
            ))}
          </select>

          {selectedJobId && (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={handlePrint}
                icon={<Printer className="w-3.5 h-3.5" />}
              >
                Print / PDF
              </Button>
              <a href={api.getReportDownloadUrl(selectedJobId)} download target="_blank" rel="noreferrer">
                <Button variant="primary" size="sm" icon={<Download className="w-3.5 h-3.5" />}>
                  Download HTML
                </Button>
              </a>
            </>
          )}
        </div>
      </div>

      <Card title="Report Preview" noPadding>
        {loading ? (
          <div className="p-6"><LoadingIndicator message="Rendering report..." /></div>
        ) : reportHtml ? (
          <div className="overflow-hidden rounded-b-xl bg-white">
            <iframe
              id="report-iframe"
              srcDoc={reportHtml}
              title="ExplainSomatic Report Preview"
              className="w-full h-[740px] border-none bg-white"
            />
          </div>
        ) : (
          <div className="p-6">
            <EmptyState
              icon={<FileText className="w-6 h-6 text-slate-400" />}
              title="No Report Available"
              description="Select a completed job."
            />
          </div>
        )}
      </Card>
    </PageTransition>
  );
};

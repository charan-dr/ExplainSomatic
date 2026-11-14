import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Tag,
  Search,
  ExternalLink,
  ShieldCheck,
  AlertCircle,
  Database,
  Info,
} from 'lucide-react';
import { Card } from '../components/Card';
import { Badge } from '../components/Badge';
import { Button } from '../components/Button';
import { LoadingIndicator } from '../components/LoadingIndicator';
import { EmptyState } from '../components/EmptyState';
import { api } from '../services/api';
import { AnalysisJob } from '../types';

export const Annotation: React.FC = () => {
  const [searchParams] = useSearchParams();
  const initialJobId = searchParams.get('jobId') || '';

  const [jobs, setJobs] = useState<AnalysisJob[]>([]);
  const [selectedJobId, setSelectedJobId] = useState<string>(initialJobId);
  const [annotations, setAnnotations] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  // Ad-hoc single lookup
  const [customChrom, setCustomChrom] = useState('chr21');
  const [customPos, setCustomPos] = useState('15043201');
  const [customRef, setCustomRef] = useState('G');
  const [customAlt, setCustomAlt] = useState('A');
  const [customResult, setCustomResult] = useState<any | null>(null);
  const [customLoading, setCustomLoading] = useState(false);

  useEffect(() => {
    api.listAnalyses().then((res) => {
      setJobs(res.jobs);
      if (!selectedJobId && res.jobs.length > 0) {
        setSelectedJobId(res.jobs[0].id);
      }
    });
  }, []);

  useEffect(() => {
    if (!selectedJobId) return;

    setLoading(true);
    api.getJobAnnotations(selectedJobId)
      .then((res) => setAnnotations(res.annotations))
      .catch((err) => console.error(err))
      .finally(() => setLoading(false));
  }, [selectedJobId]);

  const handleCustomLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setCustomLoading(true);
    try {
      // In ad-hoc mode, query ClinVar directly via our API or mock
      const posNum = parseInt(customPos) || 1;
      const res = await fetch(
        `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=clinvar&term=${customChrom.replace('chr','')}[chr]+AND+${posNum}[chrpos38]+AND+${customRef}[allele]+AND+${customAlt}[allele]&retmode=json`
      );
      const json = await res.json();
      const idList = json?.esearchresult?.idlist || [];
      if (idList.length > 0) {
        const sumRes = await fetch(
          `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=clinvar&id=${idList[0]}&retmode=json`
        );
        const sumJson = await sumRes.json();
        const doc = sumJson?.result?.[idList[0]] || {};
        setCustomResult({
          found: true,
          id: idList[0],
          title: doc.title,
          significance: doc.clinical_significance?.description || 'Unknown',
          condition: doc.trait_set?.[0]?.trait_name || 'Unspecified',
        });
      } else {
        setCustomResult({ found: false });
      }
    } catch (err: any) {
      setCustomResult({ found: false, error: err.message });
    } finally {
      setCustomLoading(false);
    }
  };

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight flex items-center gap-2">
            <Tag className="w-6 h-6 text-clinical-600" />
            Clinical Variant Annotation
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Live NCBI ClinVar evidence retrieval with registered external database status monitoring.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <label className="text-xs font-semibold text-slate-600">Active Job:</label>
          <select
            value={selectedJobId}
            onChange={(e) => setSelectedJobId(e.target.value)}
            className="text-xs font-mono rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-800 focus:outline-none focus:ring-2 focus:ring-clinical-500"
          >
            {jobs.map((j) => (
              <option key={j.id} value={j.id}>
                {j.id.slice(0, 8)}... ({j.status})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Ad-hoc Live Query Card */}
      <Card title="Ad-Hoc Live ClinVar Query" subtitle="Test assembly-aware (GRCh38) NCBI ClinVar E-utilities directly">
        <form onSubmit={handleCustomLookup} className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Chromosome</label>
              <input
                type="text"
                value={customChrom}
                onChange={(e) => setCustomChrom(e.target.value)}
                className="w-full text-xs font-mono rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Position (1-based)</label>
              <input
                type="text"
                value={customPos}
                onChange={(e) => setCustomPos(e.target.value)}
                className="w-full text-xs font-mono rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Ref Allele</label>
              <input
                type="text"
                value={customRef}
                onChange={(e) => setCustomRef(e.target.value)}
                className="w-full text-xs font-mono uppercase rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Alt Allele</label>
              <input
                type="text"
                value={customAlt}
                onChange={(e) => setCustomAlt(e.target.value)}
                className="w-full text-xs font-mono uppercase rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
          </div>

          <div className="flex items-center justify-between pt-1">
            <span className="text-[11px] text-slate-400">
              Target coordinate: {customChrom}:{customPos} {customRef}&gt;{customAlt} (GRCh38 chrpos38)
            </span>
            <Button type="submit" variant="primary" size="sm" loading={customLoading} icon={<Search className="w-3.5 h-3.5" />}>
              Query ClinVar
            </Button>
          </div>
        </form>

        {customResult && (
          <div className="mt-4 pt-4 border-t border-slate-100">
            {customResult.found ? (
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-900">
                <div className="font-bold">ClinVar Match: {customResult.title}</div>
                <div className="mt-1">Significance: <strong>{customResult.significance}</strong> &bull; Condition: {customResult.condition}</div>
              </div>
            ) : (
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-600">
                No record found in ClinVar for {customChrom}:{customPos} {customRef}&gt;{customAlt} on GRCh38.
              </div>
            )}
          </div>
        )}
      </Card>

      {/* Analysis Annotations List */}
      <Card title="Retrieved Job Annotations" subtitle="External database records retrieved during the analysis pipeline">
        {loading ? (
          <LoadingIndicator message="Loading annotations..." />
        ) : annotations.length > 0 ? (
          <div className="space-y-4">
            {annotations.map((item, idx) => (
              <div key={idx} className="p-4 bg-slate-50/70 border border-slate-200 rounded-xl space-y-3">
                <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                  <span className="text-sm font-mono font-bold text-slate-900">
                    {item.variant_key}
                  </span>
                  <Badge variant={item.annotation?.any_clinically_flagged ? 'warning' : 'neutral'} size="sm">
                    {item.annotation?.any_clinically_flagged ? 'Clinical Flag Found' : 'No Critical Flags'}
                  </Badge>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {item.annotation?.sources?.map((src: any, sIdx: number) => (
                    <div
                      key={sIdx}
                      className={`p-3 rounded-lg border text-xs ${
                        src.found
                          ? 'bg-amber-50 border-amber-200 text-amber-900'
                          : 'bg-white border-slate-200 text-slate-600'
                      }`}
                    >
                      <div className="flex items-center justify-between font-semibold mb-1">
                        <span>{src.source}</span>
                        {src.found ? (
                          <span className="text-[10px] text-amber-700 font-bold uppercase">HIT</span>
                        ) : (
                          <span className="text-[10px] text-slate-400 uppercase">NONE</span>
                        )}
                      </div>
                      <p className="text-[11px] leading-relaxed">{src.summary}</p>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState
            icon={<Tag className="w-6 h-6 text-slate-400" />}
            title="No Annotations Available"
            description="Select an analysis job with evaluated variants to review external database annotations."
          />
        )}
      </Card>
    </div>
  );
};

import axios from 'axios';
import {
  SystemStatus,
  ModelInfo,
  ObjectiveInfo,
  Objective2Status,
  AnalysisJob,
  JobStageHistory,
  InputFile,
  VariantResult,
  VariantExplanation,
  DashboardMetrics,
  CheckpointInfo
} from '../types';

const API_BASE = import.meta.env.VITE_API_BASE_URL || '/api';

const client = axios.create({
  baseURL: API_BASE,
  headers: {
    'Content-Type': 'application/json',
  },
  timeout: 30000,
});

export const api = {
  // System & Meta
  getHealth: async () => (await client.get<{ status: string; service: string }>('/health')).data,
  getSystemStatus: async () => (await client.get<SystemStatus>('/system/status')).data,
  getModels: async () => (await client.get<{ models: ModelInfo[] }>('/models')).data,
  getObjectives: async () => (await client.get<{ objectives: ObjectiveInfo[] }>('/objectives')).data,
  getObjective2Status: async () => (await client.get<Objective2Status>('/objectives/objective2/status')).data,

  // Checkpoints
  getCheckpoints: async () => (await client.get<{ checkpoints: CheckpointInfo[] }>('/checkpoints')).data,
  inspectCheckpoint: async (path?: string, arch: string = 'fusion', transformer_layers: number = 6) =>
    (await client.post('/checkpoints/inspect', { path, arch, transformer_layers })).data,

  // Dashboard & Analyses
  getDashboard: async () =>
    (await client.get<{ metrics: DashboardMetrics; recent_jobs: AnalysisJob[] }>('/dashboard')).data,
  listAnalyses: async (limit = 50, offset = 0) =>
    (await client.get<{ jobs: AnalysisJob[] }>('/analysis', { params: { limit, offset } })).data,
  submitAnalysis: async (data: FormData | Record<string, any>) => {
    if (data instanceof FormData) {
      return (await client.post<{ job_id: string; status: string; message: string }>('/analysis', data, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })).data;
    }
    return (await client.post<{ job_id: string; status: string; message: string }>('/analysis', data)).data;
  },
  getAnalysis: async (jobId: string) =>
    (await client.get<{ job: AnalysisJob; stages: JobStageHistory[]; input_files: InputFile[] }>(`/analysis/${jobId}`)).data,
  cancelAnalysis: async (jobId: string) =>
    (await client.post<{ message: string }>(`/analysis/${jobId}/cancel`)).data,
  deleteAnalysis: async (jobId: string) =>
    (await client.delete<{ message: string }>(`/analysis/${jobId}`)).data,
  getAnalysisResults: async (jobId: string) =>
    (await client.get<{ job_id: string; status: string; summary: any; variants: { items: VariantResult[]; total: number }; artifacts: any[] }>(`/analysis/${jobId}/results`)).data,

  // Variants & Explanations
  getVariants: async (jobId: string, params?: { chrom?: string; min_vaf?: number; max_vaf?: number; is_variant_call?: boolean; is_low_vaf?: boolean; limit?: number; offset?: number }) =>
    (await client.get<{ items: VariantResult[]; total: number }>(`/analysis/${jobId}/variants`, { params })).data,
  getVariantDetail: async (jobId: string, variantKey: string) =>
    (await client.get<VariantResult>(`/analysis/${jobId}/variants/${encodeURIComponent(variantKey)}`)).data,
  getVariantExplanation: async (jobId: string, variantKey: string) =>
    (await client.get<VariantExplanation>(`/analysis/${jobId}/explanations/${encodeURIComponent(variantKey)}`)).data,

  // Annotations & Reports
  getJobAnnotations: async (jobId: string) =>
    (await client.get<{ annotations: any[] }>(`/analysis/${jobId}/annotations`)).data,
  getJobReportHtml: async (jobId: string) =>
    (await client.get<string>(`/analysis/${jobId}/report`, { params: { format: 'html' }, responseType: 'text' })).data,
  getReportDownloadUrl: (jobId: string) => `${API_BASE}/analysis/${jobId}/report/download`,
  getJobArtifacts: async (jobId: string) =>
    (await client.get<{ artifacts: any[] }>(`/analysis/${jobId}/artifacts`)).data,

  // Datasets
  getDatasets: async () => (await client.get<any>('/datasets')).data,
  getCOSMICSignatures: async () => (await client.get<any>('/datasets/cosmic/signatures')).data,
  getTCGACohorts: async () => (await client.get<any>('/datasets/tcga/cohorts')).data,
  filterGnomad: async (data: any) => (await client.post<any>('/datasets/gnomad/filter', data)).data,
  getGnomadJobResults: async (
    jobId: string,
    params?: { threshold?: number; refresh?: boolean; offline?: boolean; max_batches?: number }
  ) => (await client.get<any>(`/datasets/gnomad/job/${jobId}`, { params })).data,

  // BAM Inspection & Mini Demo Pipeline
  getDemoBamInfo: async () => (await client.get<any>('/bam/demo')).data,
  getDemoBamDownloadUrl: (fileType: 'bam' | 'fasta') => `${API_BASE}/bam/demo/download/${fileType}`,
  submitDemoBamJob: async (data?: { decision_threshold?: number; device?: string }) =>
    (await client.post<{ job_id: string; status: string; message: string }>('/bam/demo/submit', data || {})).data,
  inspectBamFile: async (data: FormData | { job_id?: string }) => {
    if (data instanceof FormData) {
      return (await client.post<any>('/bam/inspect', data, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })).data;
    }
    return (await client.post<any>('/bam/inspect', data)).data;
  },
  getJobLocusBamReads: async (jobId: string, params: { chrom: string; pos_1based: number; ref: string }) =>
    (await client.get<any>(`/analysis/${jobId}/bam-reads`, { params })).data,
};

export { client };

export interface SystemStatus {
  status: string;
  platform: string;
  python_version: string;
  torch_version: string;
  cuda_available: boolean;
  gpu_name: string | null;
  pysam_native: boolean;
  pysam_backend: string;
  checkpoint_available: boolean;
  checkpoint_path: string;
  calibrated_threshold: number | null;
  default_job_id?: string;
  clinvar_health?: {
    online: boolean;
    status: string;
    status_text: string;
  };
  objective1_status: string;
  objective2_status?: string;
  objective3_status: string;
}

export interface ModelInfo {
  id: string;
  name: string;
  arch: string;
  objective: number;
  transformer_layers?: number;
  attention_heads?: number;
  fusion_heads?: number;
  input_pileup_shape?: number[];
  input_context_length?: number;
  calibrated_threshold?: number;
  status: string;
}

export interface ObjectiveInfo {
  id: string;
  title: string;
  status: string;
  description: string;
  verified_layers?: number;
  decision_threshold?: number;
  details?: Record<string, any>;
}

export interface Objective2Status {
  objective: string;
  status: string;
  is_ready: boolean;
  description: string;
  planned_features: string[];
  known_gaps: string[];
}

export interface JobStageHistory {
  stage: string;
  timestamp: string;
  message: string;
  duration_seconds: number | null;
}

export interface InputFile {
  file_type: string;
  original_filename: string;
  stored_path: string;
  file_size: number;
  sha256: string | null;
}

export interface TruthMetrics {
  total: number;
  retained_calls: number;
  low_vaf_candidates: number;
  labeled_count: number;
  truth_positives: number;
  truth_negatives: number;
  tp: number;
  fp: number;
  tn: number;
  fn: number;
  precision: number | null;
  recall: number | null;
  f1: number | null;
  low_vaf_positives: number;
  low_vaf_tp: number;
  low_vaf_recall: number | null;
}

export interface VariantResult {
  id: number;
  job_id: string;
  variant_key: string;
  chrom: string;
  pos_1based: number;
  ref: string;
  alt: string;
  depth: number;
  alt_count: number;
  vaf: number;
  is_low_vaf: boolean;
  probability: number;
  is_variant_call: boolean;
  decision_threshold: number;
  is_multiallelic: boolean;
  truth_label?: number | null;
  annotation_status?: string;
  explanation?: VariantExplanation;
  annotation?: {
    sources: AnnotationSource[];
    any_clinically_flagged: boolean;
  };
}

export interface VariantExplanation {
  top_reads: [number, number][];
  top_context_offsets: [number, number][];
  heatmap_artifact_path?: string;
  attention_artifact_path?: string;
  data?: {
    pileup_heatmap: number[][];
    context_attention: number[];
  };
}

export interface AnnotationSource {
  source: string;
  found: boolean;
  summary: string;
  detail: Record<string, any>;
  error?: string;
}

export interface JobArtifact {
  id: number;
  artifact_type: string;
  file_path: string;
  file_size: number;
  created_at: string;
}

export interface AnalysisJob {
  id: string;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  stage: string;
  progress_percent: number;
  current_step: number;
  total_steps: number;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
  error_message: string | null;
  config?: Record<string, any>;
  summary?: {
    dataset_name?: string;
    checkpoint_name?: string;
    total_candidates: number;
    retained_calls: number;
    low_vaf_candidates: number;
    report_artifact?: string;
    model_architecture: string;
    calibrated_threshold: number;
    truth_metrics?: TruthMetrics;
    completed_at: string;
  } | null;
}

export interface DashboardMetrics {
  total_jobs: number;
  completed_jobs: number;
  failed_jobs: number;
  total_candidates: number;
  retained_calls: number;
  low_vaf_candidates: number;
  vaf_distribution: {
    '0-5%': number;
    '5-10%': number;
    '10-20%': number;
    '20-50%': number;
    '50%+': number;
  };
  truth_metrics?: TruthMetrics;
}

export interface CheckpointInfo {
  filename: string;
  path: string;
  file_size: number;
  metadata?: {
    loadable: boolean;
    weights_only_verified?: boolean;
    file_size?: number;
    sha256?: string;
    keys?: string[];
    epoch?: number;
    best_metric?: number;
    calibrated_threshold?: number;
    calibration_floor_met?: boolean;
    min_recall_target?: number;
    total_model_parameters?: number;
    compatible?: boolean;
    val_metrics?: Record<string, any>;
    error?: string;
  };
}

# ExplainSomatic REST API Documentation

Base URL: `http://localhost:5000/api`

---

## 1. System & Health Endpoints

### `GET /api/health`
Health check endpoint.
- **Response (200 OK):**
```json
{
  "service": "ExplainSomatic API",
  "status": "healthy",
  "version": "1.0.0"
}
```

### `GET /api/system/status`
Returns runtime status, compute device accelerator, PyTorch version, checkpoint availability, and objective readiness.
- **Response (200 OK):**
```json
{
  "status": "operational",
  "platform": "Windows-11-10.0.26300-SP0",
  "python_version": "3.13.14",
  "torch_version": "2.14.1+cpu",
  "cuda_available": false,
  "gpu_name": null,
  "pysam_native": false,
  "pysam_backend": "pure_python_compat",
  "checkpoint_available": true,
  "checkpoint_path": "data/checkpoints/best.pt",
  "calibrated_threshold": 0.4484788179397583,
  "objective1_status": "ready",
  "objective2_status": "not_configured",
  "objective3_status": "ready"
}
```

### `GET /api/models`
Returns list of registered AI model architectures and ablation baselines.
- **Response (200 OK):**
```json
{
  "models": [
    {
      "id": "dual_stream_fusion",
      "name": "ExplainSomatic Dual-Stream CNN-Transformer",
      "arch": "fusion",
      "objective": 1,
      "transformer_layers": 6,
      "attention_heads": 8,
      "fusion_heads": 4,
      "input_pileup_shape": [5, 64, 21],
      "input_context_length": 301,
      "calibrated_threshold": 0.4485,
      "status": "production_ready"
    }
  ]
}
```

### `GET /api/objectives`
Returns summary status across Objectives 1, 2, and 3.

### `GET /api/objectives/objective2/status`
Returns detailed reserved status for Objective 2 (Tumour-only & low-VAF somatic caller).
- **Response (200 OK):**
```json
{
  "objective": "Objective 2 — Tumour-only & Low-VAF Calling",
  "status": "not_configured",
  "is_ready": false,
  "description": "Reserved workspace for tumour-only calling...",
  "planned_features": [...],
  "known_gaps": [...]
}
```

---

## 2. Checkpoint Inspection Endpoints

### `GET /api/checkpoints`
Lists available model checkpoints in `data/checkpoints/`.

### `POST /api/checkpoints/inspect`
Inspects and tests a checkpoint for architecture compatibility without executing arbitrary code.
- **Request Body (JSON):**
```json
{
  "path": "data/checkpoints/best.pt",
  "arch": "fusion",
  "transformer_layers": 6
}
```
- **Response (200 OK):**
```json
{
  "path": "data/checkpoints/best.pt",
  "metadata": {
    "loadable": true,
    "weights_only_verified": true,
    "epoch": 3,
    "calibrated_threshold": 0.4484788179397583,
    "val_metrics": {...}
  },
  "compatibility": {
    "compatible": true,
    "total_model_parameters": 377281,
    "matching_keys_count": 100,
    "missing_keys": [],
    "unexpected_keys": []
  }
}
```

---

## 3. Analysis & Job Management Endpoints

### `GET /api/dashboard`
Returns high-level statistics: total jobs, completed, candidates processed, retained calls, and VAF frequency distribution.

### `GET /api/analysis`
Lists submitted jobs with pagination.
- **Query Parameters:** `limit` (default: 50), `offset` (default: 0).

### `POST /api/analysis`
Submits a new analysis job. Supports multipart/form-data with file uploads or JSON configuration.
- **Request Body (JSON or Form):**
```json
{
  "genome_build": "GRCh38",
  "decision_threshold": 0.4485,
  "max_candidates": 50,
  "device": "cpu"
}
```
- **Response (201 Created):**
```json
{
  "job_id": "88682730-0c98-4fd5-8040-edaea4474b98",
  "status": "queued",
  "message": "Analysis submitted and queued successfully"
}
```

### `GET /api/analysis/<job_id>`
Retrieves job status, stage progression history, and input file records.

### `POST /api/analysis/<job_id>/cancel`
Cancels an active or queued job safely.

### `GET /api/analysis/<job_id>/results`
Returns comprehensive job results, including candidate variants and registered artifacts.

### `GET /api/analysis/<job_id>/variants`
Searchable and filterable variant table.
- **Query Parameters:** `chrom`, `min_vaf`, `max_vaf`, `is_variant_call`, `is_low_vaf`, `limit`, `offset`.

### `GET /api/analysis/<job_id>/variants/<variant_key>`
Retrieves granular variant details, including observed depth, VAF, model probability, decision threshold, explanation artifacts, and ClinVar annotations.

### `GET /api/analysis/<job_id>/explanations/<variant_key>`
Retrieves Grad-CAM $(64 \times 21)$ pileup heatmap, top-5 ranked reads, 301-bp cross-attention vector, and top context offsets.

### `GET /api/analysis/<job_id>/annotations`
Returns external database annotations retrieved for all variants in the job.

### `GET /api/analysis/<job_id>/report`
Returns analysis report.
- **Query Parameters:** `format` (`json` or `html`).

### `GET /api/analysis/<job_id>/report/download`
Downloads the self-contained HTML clinical report file as an attachment.

### `GET /api/analysis/<job_id>/artifacts`
Lists all disk artifacts generated for the job (HTML reports, heatmaps, attention arrays).

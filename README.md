# ExplainSomatic Full-Stack AI Platform

> **Deep-Learning Somatic Mutation Calling with Explainable Clinical Reporting**  
> *React + Vite + TypeScript + Flask + PyTorch + Objective 3 + Trained Checkpoint + Reserved Objective 2*

---

## 1. Overview

**ExplainSomatic** is an end-to-end clinical bioinformatics and deep-learning web platform for somatic mutation detection. It combines local aligned read evidence (DeepVariant-style pileup matrices) with broad sequence context ($\pm 150\text{ bp}$) through cross-attention fusion, delivering calibrated mutation predictions alongside Grad-CAM feature attribution, sequence attention curves, and assembly-aware ClinVar variant annotations.

### Key Highlights
- **Dual-Stream CNN-Transformer:** Stream A (CNN pileup encoder, $5 \times 64 \times 21$) and Stream B (6-layer, 8-head Transformer context encoder) fused via cross-attention.
- **Trained Model Checkpoint (`best.pt`):** Verified 100% parameter compatibility with safe deserialization (`weights_only=True`) and calibrated threshold cutoff (`0.4485`).
- **Objective 3 Pipeline:** Deterministic reporting layer integrating `pipeline.py`, `variant_caller.py`, `allele_resolver.py`, `explain.py`, `annotate.py`, and `report.py`.
- **Reserved Objective 2:** Isolated extensible adapter and dedicated UI workspace maintaining truthful `status: not_configured` awaiting model delivery.
- **Modern Clinical Dashboard:** 12 clean, light medical-grade views styled in Tailwind CSS with Lucide icons, Recharts visualizations, and interactive pileup heatmaps.
- **Persistent Job System:** SQLite WAL database managing real 8-stage analysis pipelines.

---

## 2. Repository Structure

```
ExplainSomatic/
├── frontend/                     # React + Vite + TypeScript + Tailwind CSS
│   ├── src/
│   │   ├── components/           # PileupHeatmap, ContextAttentionPlot, StageProgress, Card, Button...
│   │   ├── layouts/              # MainLayout, Sidebar, Navbar
│   │   ├── pages/                # 12 clinical pages (Dashboard, NewAnalysis, VariantResults, etc.)
│   │   ├── services/             # Typed Axios API client
│   │   └── types/                # TypeScript interface definitions
│   ├── package.json
│   └── vite.config.ts
├── backend/                      # Flask REST API + Service Adapters
│   ├── app/
│   │   ├── api/                  # REST API route handlers
│   │   ├── models/               # SQLite database schemas and connections
│   │   ├── repositories/         # Job and variant query repository
│   │   ├── services/             # CheckpointService, Objective1, Objective2, Objective3, Report...
│   │   └── utils/                # Cross-platform pysam compatibility layer
│   ├── tests/                    # Unit, scientific integration, and end-to-end tests
│   ├── requirements.txt
│   └── run.py                    # Flask server entry point
├── core/                         # Preserved original scientific research modules
│   ├── models.py                 # ExplainSomaticModel, CNNOnlyModel, TransformerOnlyModel
│   ├── candidate_generation.py   # Locus discovery from tumour alignments
│   ├── real_data.py              # Pileup and context tensor extraction
│   ├── losses.py                 # VAF-aware focal loss
│   ├── train_production.py       # Training and threshold calibration routines
│   ├── gradcam.py                # Convolutional Grad-CAM feature attribution
│   ├── variant_caller.py         # Calibrated inference engine
│   ├── allele_resolver.py        # ALT allele consensus from reads
│   ├── explain.py                # Grad-CAM and cross-attention summarizer
│   ├── annotate.py               # ClinVar live lookup and external stubs
│   ├── report.py                 # Clinician report generator
│   ├── TECHNICAL_REFERENCE.pdf   # Complete technical specifications
│   └── SESSION_REPORT.pdf        # Development session records
├── data/
│   ├── checkpoints/              # Model weights (best.pt, best.pt.zip)
│   ├── uploads/                  # Secure uploaded sequencing files
│   ├── references/               # Reference FASTA indices
│   ├── outputs/                  # Analysis job HTML reports and artifacts
│   └── explainsomatic.db         # Persistent SQLite database
└── docs/
    ├── ARCHITECTURE.md           # System architecture and data flow
    ├── API.md                    # REST API endpoint documentation
    ├── SETUP.md                  # Detailed Windows & Linux execution instructions
    ├── CHECKPOINT_COMPATIBILITY.md # Verification report for best.pt.zip
    ├── IMPLEMENTATION_STATUS.md  # Requirements verification matrix
    └── SOURCE_CHANGES.md         # Source audit and preservation report
```

---

## 3. Quick Start

### Windows PowerShell

1. **Install Backend Dependencies:**
   ```powershell
   python -m pip install -r backend/requirements.txt
   ```

2. **Run Automated Test Suite:**
   ```powershell
   python -m pytest backend/tests/test_api.py
   python backend/tests/test_e2e.py
   ```

3. **Start Full Application:**
   ```powershell
   # Start Flask (serves API and pre-compiled frontend)
   python backend/run.py
   ```
   Open `http://127.0.0.1:5000` in your browser.

4. **Frontend Development Server (Optional):**
   ```powershell
   cd frontend
   npm install
   npm run dev
   ```
   Open `http://localhost:5173`.

---

## 4. Verification & Testing Summary

- **Backend Unit Tests:** 13/13 passed (`pytest backend/tests/test_api.py`).
- **End-to-End Pipeline Test:** 8 real stages passed from submission through inference, Grad-CAM, ClinVar lookup, and HTML report generation (`backend/tests/test_e2e.py`).
- **Frontend TypeScript Build:** Production build passed in 11.72s (`npm run build`).
- **Checkpoint Compatibility:** `best.pt.zip` verified 100% compatible with `ExplainSomaticModel(transformer_layers=6)` with calibrated cutoff `0.4485`.

---

## 5. Regulatory & Clinical Disclaimer

**FOR RESEARCH USE ONLY (RUO).** ExplainSomatic is an investigational deep-learning software platform intended solely for academic and bioinformatics research. The neural network predictions, heuristic allele determinations, and automated annotations do not constitute an independently validated in vitro diagnostic test. Clinical treatment decisions must rely on CLIA/CAP-certified diagnostic pipelines interpreted by qualified medical geneticists or pathologists.

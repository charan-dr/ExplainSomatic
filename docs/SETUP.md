# ExplainSomatic Setup and Execution Guide

This guide provides step-by-step instructions for running ExplainSomatic on Windows (PowerShell) and Linux (Bash).

---

## Prerequisites

1. **Python 3.10 – 3.13**
2. **Node.js v18+ and npm v9+**
3. **Git**

---

## 1. Quick Start (Windows PowerShell)

### Step 1: Extract and Navigate to the Project Root
```powershell
cd path/to/ExplainSomatic
```

### Step 2: Install Backend Dependencies
```powershell
python -m pip install -r backend/requirements.txt
```

### Step 3: Verify Checkpoint Placement
Ensure `best.pt` exists in `data/checkpoints/best.pt`:
```powershell
Test-Path "data/checkpoints/best.pt"
```

### Step 4: Run Automated Tests
```powershell
python -m pytest backend/tests/test_api.py
python backend/tests/test_e2e.py
```

### Step 5: Start the Flask Backend
```powershell
python backend/run.py
```
The backend starts at `http://127.0.0.1:5000`.

### Step 6: Start the React Frontend (in a separate terminal)
```powershell
cd frontend
npm install
npm run dev
```
The frontend starts at `http://localhost:5173`. Open this URL in your web browser.

---

## 2. Production Single-Server Mode (Flask Serving Built Frontend)

Because the React frontend is pre-built to `frontend/dist`, you can also run the entire full-stack application from a single command:

```powershell
python backend/run.py
```
Then navigate your browser directly to:
`http://127.0.0.1:5000`

---

## 3. Linux / Docker Setup (Bash)

```bash
# 1. Environment setup
python3 -m venv venv
source venv/bin/activate
pip install -r backend/requirements.txt
pip install pysam  # Native C-extension on Linux

# 2. Frontend build
cd frontend
npm install
npm run build
cd ..

# 3. Start application
python backend/run.py
```

---

## 4. Environment Variables

Create a `.env` file in the project root if you wish to override default settings:

```env
FLASK_HOST=127.0.0.1
FLASK_PORT=5000
FLASK_DEBUG=0
EXPLAINSOMATIC_SECRET_KEY=your-secret-key-here
MAX_CONTENT_LENGTH=1073741824
DEFAULT_GENOME_BUILD=GRCh38
CLINVAR_TIMEOUT_SEC=8
FORCE_CPU=0
```

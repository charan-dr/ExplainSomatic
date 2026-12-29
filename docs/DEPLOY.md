# Deploying ExplainSomatic (Free Cloud URL via Docker)

ExplainSomatic packages the **React + Vite production UI** (`frontend/dist/`), **Flask + Gunicorn REST API**, **PyTorch CPU model (`best.pt`)**, **native Linux `pysam`**, and the **precomputed SEQC2 chr21 + gnomAD v4 cache** into a single self-contained multi-stage Docker container.

---

## Option A: Deploy to Render (Free Tier via GitHub Blueprint)

1. Verify `data/checkpoints/best.pt` (`4.6 MB`) and `data/precomputed/` are committed (or upload `best.pt` to your repo if deploying from GitHub):
   ```powershell
   git status
   git add Dockerfile .dockerignore render.yaml backend frontend data/precomputed data/samples data/checkpoints/best.pt
   git commit -m "Add multi-stage Docker & Render cloud deployment config"
   git push origin main
   ```
   > **Note:** Never commit patient BAM/FASTQ/VCF sequencing files or `.env` secrets.

2. Go to [Render Dashboard](https://dashboard.render.com/) $\rightarrow$ **New +** $\rightarrow$ **Blueprint** $\rightarrow$ select `charan-dr/ExplainSomatic`.
3. Render automatically reads [render.yaml](../render.yaml), builds `Dockerfile` (Stage 1 Node build + Stage 2 Python 3.11 + CPU PyTorch + native `pysam`), checks `/api/health`, and assigns a public HTTPS URL (e.g. `https://explainsomatic.onrender.com`).

---

## Option B: Deploy to Hugging Face Spaces (Free 16 GB RAM Docker Space)

Hugging Face Spaces free CPU Basic tier provides **2 vCPU / 16 GB RAM**, which is ideal for PyTorch + `pysam` inference:

1. Create a new Space at [huggingface.co/spaces](https://huggingface.co/spaces) choosing **SDK: Docker** (Blank template).
2. Add a standard `README.md` YAML frontmatter at the top of the Space repo (`sdk: docker`, `app_port: 7860`) or push this repository directly:
   ```bash
   git remote add hf https://huggingface.co/spaces/<your-username>/ExplainSomatic
   git push hf main
   ```
3. The container starts `gunicorn` on `0.0.0.0:7860` with non-root writable `/app/data`, serving both `/` (React UI) and `/api/*` cleanly.

---

## Option C: Test the Exact Docker Container Locally (Docker Desktop)

Start **Docker Desktop**, then run from the project root:

```powershell
docker build -t explainsomatic:prod .
docker run --rm -p 7860:7860 explainsomatic:prod
```

Open **http://localhost:7860** — both the React dashboard and live PyTorch/`pysam` backend run inside the Linux container.

---

## Production Single-Port Run (Without Docker, Local/LAN Demo)

```powershell
cd "c:\Users\CHARAN D R\Downloads\explain somatic"
npm --prefix frontend run build
$env:PORT="5000"; $env:FLASK_HOST="0.0.0.0"
python backend/run.py
```
Open `http://127.0.0.1:5000` (or `http://<your-local-ip>:5000` on the same Wi-Fi).

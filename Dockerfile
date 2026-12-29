# Stage 1: Build React + Vite production frontend
FROM node:20-alpine AS frontend-builder
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# Stage 2: Python + PyTorch + Native pysam + Flask + Gunicorn runtime
FROM python:3.11-slim AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PYTHONPATH="/app:/app/core" \
    PORT=7860 \
    FORCE_CPU=1

WORKDIR /app

# Runtime libs required by htslib/pysam, h5py, and PyTorch CPU
RUN apt-get update && apt-get install -y --no-install-recommends \
    libgomp1 \
    zlib1g \
    libbz2-1.0 \
    liblzma5 \
    libcurl4 \
    && rm -rf /var/lib/apt/lists/*

# Install CPU-only PyTorch first to keep image size compact for free cloud tiers
RUN pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu torch==2.5.1

COPY backend/requirements.txt backend/requirements.txt
RUN pip install --no-cache-dir -r backend/requirements.txt

# Copy backend, scientific core, built frontend bundle, and data directories cleanly
COPY backend/ ./backend/
COPY core/ ./core/
COPY --from=frontend-builder /app/frontend/dist ./frontend/dist
COPY data/ ./data/

# Ensure non-root containers (e.g., Hugging Face Spaces UID 1000) can write SQLite DB & uploads
RUN mkdir -p /app/data/uploads /app/data/references /app/data/outputs /app/data/cache \
    && chmod -R 777 /app/data

EXPOSE 7860

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD python -c "import os, urllib.request; urllib.request.urlopen(f'http://127.0.0.1:{os.environ.get(\"PORT\", 7860)}/api/health')" || exit 1

# Single worker + 4 threads keeps SQLite WAL & JobService ThreadPoolExecutor consistent
CMD ["sh", "-c", "exec gunicorn --bind 0.0.0.0:${PORT:-7860} --workers 1 --threads 4 --timeout 120 backend.run:app"]

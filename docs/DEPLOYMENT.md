# DecisionIQ — Deployment Guide

## 1. Local Development (Windows PowerShell)

**Terminal 1 — FastAPI Backend:**
```powershell
cd DecisionIQ
pip install -e .
python -m uvicorn decisioniq.api.main:app --reload --host 127.0.0.1 --port 8000
```

**Terminal 2 — Next.js Frontend:**
```powershell
cd DecisionIQ/frontend-next
npm install
npm run dev
```
Open `http://127.0.0.1:3000`. The dev client calls `http://127.0.0.1:8000/api/v1` by default. The backend CORS default includes port 3000. If your `.env` sets `DECISIONIQ_CORS_ORIGINS`, add `http://localhost:3000,http://127.0.0.1:3000`.

**Single-server mode:**
```powershell
cd DecisionIQ/frontend-next
npm run build
cd ..
python -m uvicorn decisioniq.api.main:app --host 127.0.0.1 --port 8000
```
FastAPI serves `frontend-next/out` at `http://127.0.0.1:8000/`. The static export calls `/api/v1` on the same origin.

## 2. Docker & Docker Compose (Single-Container Production Build)

```powershell
copy .env.example .env
docker compose up --build -d
```
- Builds the Next.js static export and serves it with the FastAPI API on `http://localhost:8000` with healthcheck at `/api/v1/health`.
- Persists SQLite metadata, processed Parquet versions, raw uploads, logs, and reports via mounted volumes (`./data`, `./reports`, `./logs`).

## 3. Hosting Considerations & Limitations
- Suitable for low-cost single-node VPS / Render / Railway / Fly.io deployments (2+ GB RAM recommended for datasets up to 500k rows).
- Large Excel `.xlsx` files (e.g., 525k rows via `openpyxl`) require ~45–105s initial parsing and ~460 MB peak RSS; convert recurring large feeds to CSV or Parquet for sub-second ingestion.
- Note: Docker deployment has not been executed inside a remote cloud environment during this local build; verify container runtime on your target host.

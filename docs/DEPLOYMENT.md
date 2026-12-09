# DecisionIQ — Deployment Guide

## 1. Local Development (Windows PowerShell)

**Terminal 1 — FastAPI Backend:**
```powershell
cd C:\Users\ambar\DecisionIQ
.\.venv\Scripts\python.exe -m uvicorn decisioniq.api.main:app --reload --host 127.0.0.1 --port 8000
```

**Terminal 2 — React + Vite Frontend:**
```powershell
cd C:\Users\ambar\DecisionIQ\frontend
npm run dev
```
Open `http://127.0.0.1:5173`. (When `frontend/dist` is built via `npm run build`, FastAPI also serves the compiled SPA directly at `http://127.0.0.1:8000/`.)

## 2. Docker & Docker Compose (Single-Container Production Build)

```powershell
copy .env.example .env
docker compose up --build -d
```
- Serves both the React SPA and FastAPI API on `http://localhost:8000` with healthcheck at `/api/v1/health`.
- Persists SQLite metadata, processed Parquet versions, raw uploads, logs, and reports via mounted volumes (`./data`, `./reports`, `./logs`).

## 3. Hosting Considerations & Limitations
- Suitable for low-cost single-node VPS / Render / Railway / Fly.io deployments (2+ GB RAM recommended for datasets up to 500k rows).
- Large Excel `.xlsx` files (e.g., 525k rows via `openpyxl`) require ~45–105s initial parsing and ~460 MB peak RSS; convert recurring large feeds to CSV or Parquet for sub-second ingestion.
- Note: Docker deployment has not been executed inside a remote cloud environment during this local build; verify container runtime on your target host.

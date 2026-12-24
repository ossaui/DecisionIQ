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
- Persists the SQLite database (including new raw uploads and Parquet snapshots), logs, and reports via mounted volumes (`./data`, `./reports`, `./logs`).

## 3. Hosting Considerations & Limitations
- Suitable for low-cost single-node VPS / Render / Railway / Fly.io deployments (2+ GB RAM recommended for datasets up to 500k rows).
- Large Excel `.xlsx` files (e.g., 525k rows via `openpyxl`) require ~45–105s initial parsing and ~460 MB peak RSS; convert recurring large feeds to CSV or Parquet for sub-second ingestion.
- Note: Docker deployment has not been executed inside a remote cloud environment during this local build; verify container runtime on your target host.


## 4. Production accounts + persistent data (Render API / Amplify frontend)

**Before deploying the account update:**
1. Back up the existing SQLite database and any archived datasets. Existing unowned private uploads will no longer be accessible through the API; never assign them to unknown users. The additive schema upgrade runs on API startup. Rollback to a pre-auth API would expose account datasets, so do not downgrade without first isolating the database.
2. Provision a durable PostgreSQL database with sufficient storage, a private connection where available, TLS as required by the provider, and backups. Render's ephemeral web-service filesystem is not suitable for persistent accounts or customer uploads.
3. In Render → decisioniq-backend → Environment, configure:
   - `DATABASE_URL`: the database connection string (PostgreSQL URLs are normalized for psycopg). Use the provider-prescribed TLS parameters.
   - `JWT_SECRET_KEY`: a stable random secret, generated locally with `python -c "import secrets; print(secrets.token_urlsafe(48))"`. A production API refuses to start without a sufficiently long secret. Changing it invalidates existing sessions.
   - `DECISIONIQ_ENV=production`.
   - `DECISIONIQ_CORS_ORIGINS=https://decisioniq.amplify.app` (add only approved origins).
   - Keep existing LLM provider settings; do not put keys or DB credentials in frontend build variables.
4. In Amplify keep `NEXT_PUBLIC_API_BASE=https://YOUR-RENDER-HOST/api/v1`. The Next.js static export includes the new `/auth/` route. Deploy the matching frontend and backend versions together after approving the production change.
5. Verify health, all public samples, signup and sign-in, upload, duplicate handling, logout, and isolation with two test accounts. Restart the API and sign in again to confirm data persistence.

Local SQLite works without DATABASE_URL. For stable local sessions, also set JWT_SECRET_KEY in an untracked .env. If unset in development, an ephemeral secret is generated at process startup. Newly ingested raw bytes, versions and artifacts reside in the database; PostgreSQL is a durable target only if the database itself is durable. Legacy filesystem snapshots are not automatically copied. Monitor database capacity: binary dataset versions consume storage, and backups may retain deleted data until their retention period expires. This update does not implement billing, account recovery, email verification, or distributed abuse protection.

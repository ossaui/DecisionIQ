# DecisionIQ — Universal Data Intelligence & Decision Engineering Platform

> **From Untrusted Data to Trusted Decisions.**

DecisionIQ is an industry-agnostic, full-stack data intelligence, predictive modeling, and prescriptive decision engineering platform. The backend uses **FastAPI**, **DuckDB**, **Scikit-learn / XGBoost**, and **SciPy**. The frontend uses **Next.js 16 App Router**, **TypeScript**, **Recharts**, and the **DecisionIQ Precision** design system.

Phase 2 migrated the frontend from React + Vite to Next.js. Phase 3 replaced the legacy ECharts charts with Recharts and native SVG/HTML components, removed Apache ECharts from the repository, added a reusable visualization layer, and added additive canonical analytical contracts for CSV/JSON export and BI readiness (Grafana OSS / Apache Superset). The Python engines and the existing `/api/v1` contract remain backward compatible.

---

## Key Capabilities

- **Universal Ingestion (`src/decisioniq/ingestion/`):** CSV (encoding, delimiter, and header auto-detection + chunking), multi-sheet Excel, Parquet, JSON/NDJSON, SQLite, and read-only SQL connections. Raw uploads are SHA-256 hashed and preserved separately.
- **Semantic & Data Trust (`src/decisioniq/semantic/`, `validation/`, `consistency/`, `transformation/`):**
  - Probabilistic column role inference with confidence scores, evidence, and user overrides.
  - 7-dimension Data Quality scoring distinguishing **measured** quality from **inferred proxies**.
  - Visual Data Contract Builder + Contextual Business Validation (`RET001`/`RET002`, bad-debt, zero-price, manual adjustments) with auditable rule exceptions.
  - Consistency & reconciliation engine + reversible transformation pipeline (`Preview`, `Apply`, `Rollback`).
  - Version-to-version drift monitoring (PSI, KS test, Wasserstein distance, Jensen-Shannon divergence).
- **Analytical & Business Intelligence (`src/decisioniq/profiling/`, `business/`):**
  - 7-module Universal Profiler + bootstrap CIs, assumption-checked group comparisons (t-test, Welch, Mann-Whitney U, ANOVA, Kruskal-Wallis), Mutual Information, target leakage screening, Isolation Forest + LOF anomalies, temporal change-points, and industry adapters (`retail`, `banking`, `manufacturing`, `generic`).
- **Predictive & Explainable ML (`src/decisioniq/ml/`):**
  - Feasibility & leakage gates, leak-free `ColumnTransformer` pipelines, baseline + tree/boosting leaderboards, time-series forecasting with 80%/95% intervals, permutation importance, 1D PDP, local row explanations, and Model Cards.
- **Prescriptive Decision Studio (`src/decisioniq/decision/`):**
  - Interactive What-If & Monte Carlo simulation, Tornado sensitivity, HiGHS Linear Programming resource allocation, and perturbation-tested Decision Trust Gates.
- **Grounded AI Analyst & Reporting (`src/decisioniq/ai/`, `reporting/`):**
  - Read-only DuckDB SQL firewall + deterministic insight synthesis (works 100% offline; optional LLM polish via `.env`) + `PDF`, `HTML`, `XLSX`, `CSV`, and `JSON` report exports.

---

## Local Setup & Start Commands (Windows PowerShell)

### 1. Clone & Install the Backend

```powershell
git clone https://github.com/ossaui/DecisionIQ.git
cd DecisionIQ
pip install -e .
pip install fastapi uvicorn python-multipart sqlalchemy scikit-learn xgboost chardet matplotlib httpx statsmodels scipy duckdb pyarrow openpyxl pandera pyyaml psutil
```

### 2. Install the Next.js Frontend

```powershell
cd frontend-next
npm install
cd ..
```

### 3. Start the Application

**Option A — Single-Server Mode (FastAPI serves the Next.js static export and the API on port `8000`):**

```powershell
cd frontend-next
npm run build
cd ..
python -m uvicorn decisioniq.api.main:app --reload --host 127.0.0.1 --port 8000
```

- Application UI: `http://127.0.0.1:8000/`
- Health check: `http://127.0.0.1:8000/api/v1/health`
- OpenAPI Swagger UI: `http://127.0.0.1:8000/docs`

**Option B — Separate Dev Servers (hot reload for the frontend and backend):**

- Terminal 1 (Backend):
  ```powershell
  python -m uvicorn decisioniq.api.main:app --reload --host 127.0.0.1 --port 8000
  ```
- Terminal 2 (Frontend):
  ```powershell
  cd frontend-next
  npm run dev
  ```
  Open `http://127.0.0.1:3000/`.

The dev client calls `http://127.0.0.1:8000/api/v1` by default. The backend CORS default includes port 3000. If your `.env` sets `DECISIONIQ_CORS_ORIGINS`, add `http://localhost:3000,http://127.0.0.1:3000`.

### 4. Docker Compose (Optional)

```powershell
copy .env.example .env
docker compose up --build -d
```

The Dockerfile builds the Next.js static export and copies it into the Python image. FastAPI serves it at `/`.

---

## Verified Benchmarks (`reports/benchmarks/platform_scale_benchmark.json`)

Measured locally on Windows 11 (16 GB RAM, CPU-only):

| Dataset | Rows | Ingestion | Profiling | Validation | DuckDB Query | RSS Memory |
|---|---:|---:|---:|---:|---:|---:|
| `synthetic_1000` | 1,000 | 0.016s | 0.040s | — | 0.064s | 176.7 MB |
| `synthetic_10000` | 10,000 | 0.017s | 0.059s | — | 0.033s | 181.9 MB |
| `synthetic_100000` | 100,000 | 0.040s | 0.456s | — | 0.039s | 192.5 MB |
| `ai4i2020.csv` (Manufacturing) | 10,000 | 0.025s | 0.317s | 0.182s | 0.035s | 190.1 MB |
| `bank-full.csv` (Banking) | 45,211 | 0.064s | 1.064s | 0.612s | 0.036s | 195.7 MB |
| `online_retail_II.xlsx` (Retail) | 525,461 | 87.802s | 5.064s | 7.032s | 0.035s | 479.4 MB |

---

## Testing

### Backend

```powershell
pytest tests -v
```

Latest verified run: **211 passed, 0 failed** (Phase 3).

### Frontend

```powershell
cd frontend-next
npm run lint
npm run typecheck
npm test
npm run build
npm run test:routes
```

- `npm run lint` runs ESLint with TypeScript and React Hooks rules.
- `npm run typecheck` runs `next typegen` and `tsc --noEmit`.
- `npm test` runs Vitest component, adapter, contract, and registry tests.
- `npm run build` writes the static export to `frontend-next/out`.
- `npm run test:routes` checks the 24 routes and the absence of Vite-only environment access.

### Phase 3 verification

```powershell
.venv/Scripts/python.exe scripts/verify_phase3_numerical_parity.py
.venv/Scripts/python.exe scripts/benchmark_visualization.py
```

- Numerical parity: 11 checks passed against the live API.
- Performance benchmark: 10k, 100k, and 500k synthetic rows. At 500k rows: numeric inspect 375 ms / 15 bins / 3.4 KB, preview page 217 ms, profiling 8.3 s, temporal 766 ms / 180 points.

The Phase 2 test log is in `docs/phase-2-report.md`. The Phase 3 test log and limitations are in `docs/phase-3-verification-report.md`.

---

## Documentation

- [Phase 3 Verification Report](docs/phase-3-verification-report.md)
- [Phase 3 Visualization Migration](docs/phase-3-visualization-migration.md)
- [Visualization Architecture](docs/visualization-architecture.md)
- [Analytical Data Contracts](docs/analytical-data-contracts.md)
- [BI Integration Readiness](docs/bi-integration-readiness.md)
- [Phase 2 Report](docs/phase-2-report.md)
- [Dependency Inventory](docs/dependency-inventory.md)
- [Architecture Audit](docs/architecture-audit.md)
- [Migration Plan](docs/migration-plan.md)
- [Feature Parity Checklist](docs/feature-parity-checklist.md)
- [Connector Feasibility](docs/connector-feasibility.md)
- [Architecture](docs/ARCHITECTURE.md)
- [User Guide](docs/USER_GUIDE.md)
- [Data Contracts & Contextual Validation](docs/DATA_CONTRACTS.md)
- [Statistical Methodology](docs/STATISTICAL_METHODOLOGY.md)
- [ML & Explainability Methodology](docs/ML_METHODOLOGY.md)
- [Decision Engine](docs/DECISION_ENGINE.md)
- [API Reference](docs/API_REFERENCE.md)
- [Testing Guide](docs/TESTING.md)
- [Deployment Guide](docs/DEPLOYMENT.md)
- [Business Case Studies](docs/BUSINESS_CASE_STUDIES.md)
- [Project Completion Matrix](docs/PROJECT_COMPLETION_MATRIX.md)

---

## Phase 3 Scope Notes

- No Power BI, Entra ID, Power BI Embedded, Grafana Cloud, Grafana Enterprise, or commercial Superset hosting.
- No mandatory paid LLM API. The AI Analyst works in deterministic mode without a key.
- Grafana OSS and Apache Superset are optional extension points only. No connector is deployed. Canonical entities, catalog/schema endpoints, and CSV/JSON exports are ready; see `docs/bi-integration-readiness.md`.
- Apache ECharts is removed. The legacy `frontend/` Vite app, legacy `dashboard/`, and `scripts/build_dashboard.py` were retired (decision D3); rollback is through git history.
- Chart PNG export was retired and replaced by CSV/JSON export, fullscreen view, and paginated data tables.
- Phase 4 has not started.

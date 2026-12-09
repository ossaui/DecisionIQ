# DecisionIQ — Universal Data Intelligence & Decision Engineering Platform

> **From Untrusted Data to Trusted Decisions.**

DecisionIQ is an industry-agnostic, full-stack data intelligence, predictive modeling, and prescriptive decision engineering platform built with **FastAPI**, **DuckDB**, **Scikit-learn / XGBoost**, **SciPy**, and **React + TypeScript + Vite + Apache ECharts** using the **DecisionIQ Precision** design system.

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

### 1. Clone & Install Dependencies

```powershell
<<<<<<< HEAD
git clone https://github.com/ossaui/DecisionIQ.git
cd DecisionIQ
pip install -e .
pip install fastapi uvicorn python-multipart sqlalchemy scikit-learn xgboost chardet matplotlib httpx
=======
cd DecisionIQ
.\.venv\Scripts\python.exe -m uvicorn decisioniq.api.main:app --reload --host 127.0.0.1 --port 8000
>>>>>>> origin/master
```

```powershell
cd frontend
npm install
npm run build
cd ..
```

### 2. Start the Application

**Option A — Single-Server Mode (serves React UI + FastAPI API on port `8000`):**

```powershell
python -m uvicorn decisioniq.api.main:app --reload --host 127.0.0.1 --port 8000
```

- Application UI: `http://127.0.0.1:8000/`
- Health check: `http://127.0.0.1:8000/api/v1/health`
- OpenAPI Swagger UI: `http://127.0.0.1:8000/docs`

**Option B — Separate Dev Servers (Hot-Reload Frontend + Backend):**

<<<<<<< HEAD
- Terminal 1 (Backend):
  ```powershell
  python -m uvicorn decisioniq.api.main:app --reload --host 127.0.0.1 --port 8000
  ```
- Terminal 2 (Frontend):
  ```powershell
  cd frontend
  npm run dev
  ```
  Open `http://127.0.0.1:5175/`.
=======
```powershell
cd DecisionIQ\frontend
npm install
npm run dev
```
>>>>>>> origin/master

### 3. Docker Compose (Optional)

```powershell
copy .env.example .env
docker compose up --build -d
```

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

```powershell
pytest tests -v
```

Latest verified run: **202 passed, 0 failed**.

---

## Documentation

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

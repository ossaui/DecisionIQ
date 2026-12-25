# DecisionIQ

**Data quality, predictive analytics & decision support — from unreliable inputs to evidence-backed decisions.**

[**Try the live application**](https://decisioniq.amplify.app/) · [**API reference**](docs/API_REFERENCE.md) · [**Architecture**](docs/ARCHITECTURE.md) · [**Methodology**](docs/STATISTICAL_METHODOLOGY.md)

| 24 workspace routes | 213 backend tests passed¹ | 4 sample workspaces |
| :---: | :---: | :---: |
| Next.js + FastAPI | Verified locally | Retail, banking, manufacturing & synthetic |

## Why DecisionIQ?

A model can be accurate on paper and still support a poor business decision when its inputs contain missing values, duplicate records, inconsistent definitions, leakage or unstable assumptions.

DecisionIQ helps analysts investigate **whether data is reliable enough to use, what it reveals, and how sensitive a proposed decision is to uncertainty**. It combines statistical analysis, data contracts, machine learning and decision simulation in one interactive workspace rather than treating each step as a separate tool.

## Explore the workflow

1. **Ingest** a file or load an isolated sample workspace. Inspect its schema, inferred column roles and raw snapshot.
2. **Validate** the data against contracts and business rules. Investigate missingness, anomalies, duplicates, consistency and drift.
3. **Analyze** relationships, temporal patterns, segment-level KPIs and possible drivers. Distinguish association from causation.
4. **Predict** where the data supports an appropriate task. Compare trained models against baselines using held-out evaluation.
5. **Decide** by changing scenario assumptions, simulating uncertainty and checking stability before recommending an action.
6. **Explain** findings through the AI Analyst, evidence-backed reports and exportable summaries.

```mermaid
flowchart LR
    A[CSV / Excel / Parquet / JSON / SQLite] --> B[Ingestion & schema inference]
    B --> C[Data trust & validation]
    C --> D[Statistical & business analysis]
    D --> E[Predictive modeling]
    D --> F[Scenario simulation]
    E --> F
    F --> G[Decision trust gates]
    C --> H[AI Analyst & reports]
    D --> H
    E --> H
    G --> H
```

## What you can do

| Module | Capabilities |
|---|---|
| **Data ingestion & explorer** | CSV encoding and delimiter detection, multi-sheet Excel, Parquet, JSON/NDJSON, SQLite, pagination and column inspection. Raw files are hashed with SHA-256 before archiving. |
| **Data trust** | Semantic role inference with confidence and overrides; seven-dimension quality scoring; data contracts, business rules, contextual exceptions and reconciliation. Preview and apply reversible transforms; compare versions for drift. |
| **Statistical intelligence** | Distribution profiles, correlations, group-comparison tests with assumption checks, bootstrap intervals, feature relationships, missingness, outliers and temporal analysis. |
| **Business intelligence** | Retail, banking, manufacturing and generic adapters; segment-level metrics and diagnostics with documented limitations. |
| **Predictive intelligence** | Feasibility and leakage checks, train/validation/test separation, baseline and tree/boosting model comparisons, clustering, backtested forecasting and explainability tools. |
| **Decision Studio** | Interactive what-if scenarios, Monte Carlo uncertainty estimates, sensitivity analysis, constrained allocation via linear programming and decision reliability gates. |
| **AI Analyst & reporting** | Grounded summaries from computed evidence and dataset-scoped DuckDB queries; optional OpenAI-compatible LLM refinement. Export PDF, HTML, XLSX, CSV and JSON reports. |

## Try the sample workspaces

Open [DecisionIQ](https://decisioniq.amplify.app/) and choose a sample from **Overview** or **Datasets & Upload**.

| Sample | Dataset | Example question |
|---|---|---|
| Retail · Supermarket | **50,783 transactions × 11 columns** | Which stores and product groups contribute most to recorded sales? What if demand or pricing changes? |
| Manufacturing | AI4I predictive maintenance, 10,000 rows | Which sensor patterns are associated with machine failures? |
| Banking | Bank marketing, 45,211 rows | Which segments are associated with campaign conversion, and what information might leak the outcome? |
| Synthetic | Small transaction sample | How do ingestion, validation and profiling behave on a simple dataset? |

The supermarket sample preserves all 50,783 records in a roughly **1 MB Parquet file** with replaced identifiers and store labels. Retail sample analysis runs as a background job to avoid holding one long browser request. See [dataset provenance and limitations](data/demo/README.md).

**Retail scenario example:** demand and price changes can be evaluated using the recorded transactions. Because the source does not contain observed costs or cancellations, contribution estimates depend on an explicitly assumed cost ratio; profit and return rates are not treated as observed facts.

## Architecture & technology

```mermaid
flowchart TB
    U[Browser] --> FE[Next.js static frontend]
    FE -->|REST / api/v1| API[FastAPI backend]
    API --> ING[Ingestion & validation]
    API --> ML[Statistical and ML engines]
    API --> DEC[Decision engineering]
    API --> AUTH[Argon2id + revocable JWT sessions]
    AUTH --> DB[(SQLite / PostgreSQL: users, datasets, versions, artifacts)]
    ING --> DB
    ML --> DB
    DEC --> DB
    API --> AI[Grounded AI Analyst]
    AI --> DUCK[DuckDB analysis]
    AI -. optional .-> LLM[OpenAI-compatible API]
```

| Layer | Stack |
|---|---|
| Frontend | Next.js 16 App Router, React, TypeScript, Tailwind CSS, TanStack Query, Recharts and ECharts |
| Backend | Python, FastAPI, Pydantic, SQLAlchemy, Argon2id, JWT |
| Data processing | pandas, NumPy, DuckDB, PyArrow, SQLite / PostgreSQL |
| Statistics & ML | SciPy, statsmodels, scikit-learn, XGBoost |
| Deployment | AWS Amplify (static frontend) + Render (Python API); optional Docker Compose |
| Validation & testing | Pandera, pytest, TypeScript checks, route tests and GitHub Actions |

## Get started locally

**Prerequisites:** Python 3.11+ (3.12 recommended), Node.js 22, npm and Git.

### 1. Install the backend

Commands for Windows PowerShell (use `source .venv/bin/activate` on macOS/Linux):

```powershell
git clone https://github.com/ossaui/DecisionIQ.git
cd DecisionIQ
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
python -m pip install -e . pytest fastapi uvicorn python-multipart python-dotenv sqlalchemy scikit-learn xgboost chardet matplotlib httpx statsmodels scipy duckdb pyarrow openpyxl pandera pyyaml psutil
```

The explicit dependency list matches the app's runtime configuration. The checked-in `requirements.txt` is a historical Windows environment export, not a portable installation file.

### 2. Install and build the frontend

```powershell
cd frontend-next
npm ci
npm run build
cd ..
```

### 3. Start DecisionIQ

```powershell
python -m uvicorn decisioniq.api.main:app --host 127.0.0.1 --port 8000
```

- **Workspace:** http://127.0.0.1:8000/
- **Swagger API:** http://127.0.0.1:8000/docs
- **Health check:** http://127.0.0.1:8000/api/v1/health

For frontend hot reload, run `npm run dev` in `frontend-next/` in a second terminal and open http://127.0.0.1:3000/. The dev client defaults to the local backend on port 8000.

**Docker alternative:** from the repository root, run `docker compose up --build -d` and open http://localhost:8000/. Compose mounts the local data, report and log directories. Its default environment file is `.env.example`; configure a private local override if you need provider secrets.

## Accounts and personal workspaces

The Overview and four packaged samples remain public. Uploading a personal dataset or opening Projects / Datasets & Upload requires an account. Sign up with your email and a unique password of at least 12 characters, then return to the upload page. Your saved datasets are available when you sign in again; duplicates of the same exact file are rejected within your account using SHA-256, while other users can upload their own copy. Removing a personal dataset permanently removes its database-backed raw bytes, versions and analytical artifacts, and allows re-upload.

All personal dataset, version, report and job endpoints enforce authenticated ownership. Packaged samples are read-only: exploratory computations are available, but transformations, saved views and persistent edits require a personal dataset. Sessions are eight-hour signed bearer tokens, revocable on logout; the frontend holds them in session storage for the current browser tab. Sign-in is rate limited per API process.

| Backend variable | Purpose |
|---|---|
| `JWT_SECRET_KEY` | Stable random signing secret (at least 32 characters); required in production. Generate with `python -c "import secrets; print(secrets.token_urlsafe(48))"`. Never put it in Amplify or GitHub. |
| `DATABASE_URL` | Durable SQLAlchemy PostgreSQL URL (e.g. `postgresql+psycopg://USER:PASSWORD@HOST:5432/DBNAME?sslmode=require`). Standard `postgresql://` / `postgres://` URLs are accepted. Blank uses SQLite. |
| `DECISIONIQ_DB_PATH` | Local SQLite file when DATABASE_URL is not set (default `data/warehouse/decisioniq.db`). |

New raw uploads and Parquet snapshots are stored inside the database, alongside metadata and artifacts, so an external PostgreSQL database can preserve them after a Render restart. Existing unowned private records are quarantined rather than assigned to a new account; arrange a verified migration/export if needed. Configure backups, storage and retention policies before accepting customer data.

## Configure the AI Analyst (optional)

The deterministic analyst works without a paid LLM key. To enable natural-language refinement, copy `.env.example` to a local, untracked `.env` for non-Docker local development, or set the variables in the backend host's environment.

| Environment variable | OpenAI | Groq example |
|---|---|---|
| `DECISIONIQ_LLM_API_KEY` | Your OpenAI secret key | Your Groq secret key |
| `DECISIONIQ_LLM_BASE_URL` | `https://api.openai.com/v1` | `https://api.groq.com/openai/v1` |
| `DECISIONIQ_LLM_MODEL` | `gpt-4o-mini` | `openai/gpt-oss-20b` |

The provider must support the OpenAI-compatible chat completions endpoint. Use an active model available to your provider account. Never append `/v1` to a secret key or expose it in a frontend variable, commit, log or screenshot.

If the provider fails (including invalid credentials or exhausted usage limits), DecisionIQ retains its deterministic analytical response. External LLM refinement sends the question and derived analytical facts to the configured provider; avoid confidential data without an appropriate privacy arrangement.

## Deployment

The current public demo uses a split deployment.

| Backend — Render | Frontend — AWS Amplify |
|---|---|
| Repository: this project, branch `master` | Repository: this project, branch `master` |
| Blueprint: [`render.yaml`](render.yaml) | Root: `frontend-next/` |
| Python runtime; start command: `uvicorn decisioniq.api.main:app --host 0.0.0.0 --port $PORT` | Framework: Next.js; build: `npm ci && npm run build` |
| Health check: `/api/v1/health` | Static export: `out/` |
| Configure `DATABASE_URL`, a stable `JWT_SECRET_KEY`, and `DECISIONIQ_CORS_ORIGINS` for the actual frontend origin. Keep LLM secrets on this service. | Set `NEXT_PUBLIC_API_BASE` to your backend's HTTPS URL plus `/api/v1`. |

The checked-in Blueprint defines OpenAI defaults; if you use Groq or another provider, verify the backend environment values after any Blueprint synchronization. Frontend API URLs are compiled at build time. See the [deployment guide](docs/DEPLOYMENT.md) for local hosting and Docker details.

## Validation & reproducibility

¹ **Last verified local run for the account update:** 213 backend pytest tests passed (all 203 original cases plus 10 account, isolation, duplicate, persistence, job, SQL sandbox and CORS cases). One PostgreSQL integration case was skipped locally because a PostgreSQL server was not available; GitHub CI has a dedicated PostgreSQL service to run it. Three frontend route tests, TypeScript checks and the 28-route static build passed. The browser verified the full account/upload/delete/re-upload flow. The existing supermarket test still verified all 50,783 rows.

Run the checks yourself:

```powershell
python -m pytest tests -q
cd frontend-next
npm run typecheck
npm run test:routes
npm run build
```

The repository includes [GitHub Actions CI](.github/workflows/ci.yml). Local results are not a guarantee of live hosting capacity or future CI results.

### Selected historical performance measurements

The earlier Windows 11 CPU-only benchmark (16 GB RAM) measured the following individual pipeline stages. These are historical local experiment results, not current cloud response times or end-to-end latency.

| Dataset | Rows | Ingestion | Profiling | DuckDB query |
|---|---:|---:|---:|---:|
| Synthetic | 100,000 | 0.040 s | 0.456 s | 0.039 s |
| Manufacturing | 10,000 | 0.025 s | 0.317 s | 0.035 s |
| Banking | 45,211 | 0.064 s | 1.064 s | 0.036 s |

The default Retail demo has since been replaced with the smaller packaged supermarket dataset. To reproduce a benchmark on your own hardware, see [benchmark scripts](scripts/).

## Project layout

```text
DecisionIQ/
├── frontend-next/        # Current Next.js workspace UI
├── src/decisioniq/       # API, analytical engines and storage
│   ├── ingestion/        # File loaders and metadata
│   ├── profiling/        # Statistics, anomalies and relationships
│   ├── validation/       # Contracts and quality rules
│   ├── ml/               # Modeling, forecasting and explainability
│   ├── decision/         # Simulation, optimization and trust gates
│   ├── ai/               # Grounded analyst
│   └── api/              # FastAPI application
├── configs/              # Industry profiles and business rules
├── data/demo/            # Packaged supermarket demo
├── tests/                # Regression and integration tests
├── docs/                 # Methodology, architecture and guides
├── Dockerfile
└── render.yaml
```

## Documentation

| Guide | What it covers |
|---|---|
| [Architecture](docs/ARCHITECTURE.md) · [User guide](docs/USER_GUIDE.md) | Components and workspace operation |
| [Data contracts](docs/DATA_CONTRACTS.md) · [Statistical methodology](docs/STATISTICAL_METHODOLOGY.md) | Validation and analytical methods |
| [ML methodology](docs/ML_METHODOLOGY.md) · [Decision engine](docs/DECISION_ENGINE.md) | Evaluation, explainability and assumptions |
| [API reference](docs/API_REFERENCE.md) · [Testing](docs/TESTING.md) | API integration and verification |
| [Business case studies](docs/BUSINESS_CASE_STUDIES.md) | Industry use cases |
| [Deployment](docs/DEPLOYMENT.md) · [Completion matrix](docs/PROJECT_COMPLETION_MATRIX.md) | Hosting and implementation status |

## Current limitations & roadmap

DecisionIQ is an analytical **prototype**, not a certified multi-tenant production platform.

- **Security:** account authentication, password hashing, scoped access and duplicate checks are implemented; email verification, password recovery, distributed rate limiting, deeper infrastructure hardening and an independent security audit remain necessary before commercialization. Browser bearer tokens are accessible to JavaScript; deploy a restrictive CSP and HTTPS. Do not upload regulated or confidential data until privacy controls and provider arrangements are reviewed.
- **Persistence:** local SQLite depends on its filesystem; use a durable PostgreSQL database in production. Back up the database and monitor storage growth, memory and connection limits. Existing unowned legacy files are not automatically migrated or claimed.
- **Resource constraints:** high-volume ingestion, training and analysis may exceed free hosting limits. Background sample analysis helps avoid request timeouts but does not eliminate CPU or memory requirements.
- **Statistical interpretation:** associations are not causal evidence; forecasts and scenario outcomes depend on data quality, validation design and assumptions. Missing inputs are marked as unavailable or assumption-based.
- **Extensions:** external BI connectors, account-based usage quotas and payment workflows are future scope, not current features.

**Built for evidence-first data science:** inspect the data, test the model, and challenge the decision before acting.

### Security and privacy

See [security review](docs/SECURITY_AUDIT.md) and the [release checklist](docs/DEPLOYMENT.md#security-release-checklist). Personal uploads require authentication. The default file ceiling is 25 MiB (8 MiB for JSON), 250,000 rows, 512 columns and five million cells, whichever applies first. CSV fields are subject to the Python CSV parser limit. Workbooks have separate expansion limits. SQLite imports read ordinary tables only. User patterns must use RE2-compatible syntax. Analyst SQL accepts a restricted range of SELECT/CTE analytics on the dataset.

When an LLM key is enabled, the question and selected findings, potentially including labels, statistical values and identifiers, go to the configured HTTPS provider. Redaction is best effort. Leave the key unset for local deterministic processing. Explicit SQL is handled locally. Never commit keys or put them in NEXT_PUBLIC_* variables. Use DECISIONIQ_LLM_HOSTS to restrict provider hosts and DECISIONIQ_UPLOAD_MB to lower the upload cap. These are backend variables.

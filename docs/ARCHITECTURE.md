# DecisionIQ — Architecture

## High-Level System Design

DecisionIQ separates raw data preservation, analytical computation, metadata persistence, and interactive UI rendering:

```mermaid
flowchart LR
    UI["Next.js 16 App Router + TypeScript (DecisionIQ Precision UI)"] -->|REST JSON / Multipart| API["FastAPI Backend (/api/v1)"]
    API --> ING["Universal Ingestion (CSV/Excel/JSON/Parquet/SQLite/SQL)"]
    ING -->|SHA-256 Archive| RAW["data/raw/ (Immutable)"]
    ING -->|Parquet Snapshot| PROC["data/processed/ (Versioned)"]
    API --> TRUST["Data Trust (Semantic, Schema, Constraints, Contextual Rules, Consistency, Quality, Drift)"]
    API --> ANALYTICS["Analytics (7 Profilers, Advanced Stats, Feature Intel, Anomalies, Temporal, BI, Diagnostics)"]
    API --> ML["Predictive (Feasibility, Pipelines, Forecasting, Explainability, Model Card)"]
    API --> DEC["Prescriptive (What-If, Monte Carlo, LP Optimization, Trust Gates)"]
    API --> AI["AI Analyst (DuckDB Read-Only SQL + Grounded Synthesis)"]
    API --> REP["Reporting (PDF, HTML, JSON, CSV, XLSX)"]
    API --> STORE["SQLite Store (data/warehouse/decisioniq.db)"]
```

## Module Boundaries

- `src/decisioniq/ingestion/`: `DataLoader` and `UniversalDataLoader` with encoding/delimiter/header detection, chunked reading, progress callbacks, and cancellation tokens.
- `src/decisioniq/semantic/`: `SemanticClassifier` with confidence scores, supporting evidence, alternative roles, and persisted user overrides.
- `src/decisioniq/validation/`: `DatasetContract`, `SchemaValidator`, `ConstraintValidator`, `BusinessRuleEngine`, `ContextualValidationEngine` (with `RuleExceptionManager` & audit trail), `DataQualityEngine` (7 dimensions separating measured vs proxy), and `drift.py` (PSI, KS, Wasserstein, JS divergence).
- `src/decisioniq/consistency/` & `src/decisioniq/transformation/`: Conflict detection and reversible transformation recipes producing versioned Parquet snapshots with rollback.
- `src/decisioniq/profiling/`: `UniversalProfiler` + 7 core engines + `AdvancedStatisticsEngine`, `FeatureIntelligenceEngine`, `AnomalyIntelligenceEngine`, and `TemporalIntelligenceEngine`.
- `src/decisioniq/business/`: Industry adapters (`retail`, `banking`, `manufacturing`, `generic`) exposing explicit formulas and `DiagnosticEngine` driver decompositions.
- `src/decisioniq/ml/`: `MLStudioEngine` (feasibility checks, leak-free `ColumnTransformer` pipelines, baselines, leaderboard, Model Cards), `ForecastingEngine` (Seasonal Naive, Holt-Winters, ARIMA, Causal Lag Ridge), and `ExplainabilityEngine` (Permutation Importance, SHAP when installed, 1D PDP, local contributions, fairness).
- `src/decisioniq/decision/`: `DecisionStudioEngine` (What-If, Monte Carlo, Tornado sensitivity, HiGHS LP allocation, perturbation stability & Trust Gates).
- `src/decisioniq/ai/`: `AIAnalystEngine` with DuckDB read-only SQL firewall and deterministic grounded synthesis.
- `src/decisioniq/reporting/`: `ReportGenerator` supporting 5 audience profiles and `pdf`/`html`/`json`/`csv`/`xlsx` exports.
- `src/decisioniq/storage/` & `src/decisioniq/api/`: SQLAlchemy SQLite persistence + background `JobManager` + FastAPI routes.
- `frontend-next/`: Next.js 16 App Router, React 19, strict TypeScript, Tailwind CSS (`DecisionIQ Precision` tokens), TanStack Query, TanStack Table, Recharts, and native SVG/HTML visualization components. ECharts is removed. The build is a static export served by FastAPI.
- `frontend/`: legacy React 18 + Vite app. Retired in Phase 3 (decision D3); available in git history.

## Frontend Architecture (Phase 2)

```
frontend-next/
  app/
    layout.tsx                 # fonts, theme bootstrap, providers
    page.tsx                   # redirect to the last page or /overview
    (workspace)/
      layout.tsx               # AppShell
      <route>/page.tsx         # 24 routes
  components/
    layout/AppShell.tsx
    CommandPalette.tsx
    StatusBadge.tsx
    visualizations/core/       # ChartContainer, tooltip, legend, states
    visualizations/statistical/ # Recharts + native SVG/HTML charts
    visualizations/decision/   # Sensitivity tornado, allocation chart
  features/
    overview/ datasets/ explorer/ data-trust/ analytics/ predictive/ decision/ resources/
  lib/
    api/client.ts              # typed client for all 48 endpoints
    navigation.ts              # route and navigation map
    connectors/                # Grafana/Superset extension points
    visualizations/palette.ts
  providers/
    workspace.tsx              # route-aware client state
    query-provider.tsx
  types/
  tests/routes.test.mjs
```

- The interactive analytical pages are client components. Server components are used for the route shells and metadata.
- The API client is the only place that knows the base URL. In development it defaults to `http://127.0.0.1:8000/api/v1`; in the static export it uses `/api/v1` on the same origin.
- `WorkspaceProvider` reads `localStorage` after mount. This avoids a server/client hydration mismatch.
- The route map is centralized in `lib/navigation.ts`. The sidebar, command palette, and redirects use it.
- ECharts is temporary. Phase 3 replaces the remaining charts and removes the dependency.
- `lib/connectors/` defines a stable `AnalyticalContract`. Grafana OSS and Apache Superset adapters consume it. No connector makes network calls in Phase 2.

## Security & Single-User Local Mode

- Uploaded filenames are sanitized and sized-checked; raw files are hashed and stored read-only.
- AI SQL queries pass an allowlist (`SELECT`/`WITH` only) and keyword blocklist (`DROP`, `INSERT`, `COPY`, `READ_CSV`, `ATTACH`, `PRAGMA`, etc.).
- No external LLM credentials are required for core operation. Optional LLM integration reads `DECISIONIQ_LLM_API_KEY` from environment variables.
- Local single-user mode runs without multi-tenant auth; if exposed on a network, place behind an authenticated reverse proxy.

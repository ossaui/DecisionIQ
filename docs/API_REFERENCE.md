# DecisionIQ — API Reference

Base URL: `/api/v1` (Interactive Swagger UI at `/docs`, ReDoc at `/redoc`).

| Domain | Method & Path | Purpose |
|---|---|---|
| Health & Benchmarks | `GET /health`, `GET /benchmarks` | Liveness probe & cross-industry benchmark JSON |
| Workspaces | `GET /projects`, `POST /projects` | List & create isolated projects |
| Ingestion & Demo | `GET /datasets`, `POST /datasets/upload`, `POST /datasets/demo/{sample_key}`, `POST /datasets/{id}/analyze` | Upload CSV/Excel/Parquet/JSON/SQLite, launch isolated demo, run full pipeline |
| Explorer | `GET /datasets/{id}/preview`, `GET /datasets/{id}/columns/{col}/inspect` | Server-side paginated/sorted/filtered rows & column distribution/quantiles |
| Semantics | `GET /datasets/{id}/semantic`, `PUT /datasets/{id}/semantic/overrides` | Role inference with confidence & user overrides |
| Data Trust | `GET /datasets/{id}/quality`, `GET /datasets/{id}/contract`, `PUT /datasets/{id}/contract`, `GET /datasets/{id}/validation`, `POST /datasets/{id}/validation/exceptions` | 7D quality, visual contract CRUD, contextual validation, auditable exceptions |
| Consistency & Versions | `GET /datasets/{id}/consistency`, `POST /datasets/{id}/transform/preview`, `POST /datasets/{id}/transform/apply`, `POST /datasets/{id}/versions/{vid}/rollback`, `GET /datasets/{id}/drift` | Conflict detection, dry-run diff, versioned apply/rollback, drift metrics |
| Analytics | `GET /datasets/{id}/profiling`, `GET /datasets/{id}/statistics`, `GET /datasets/{id}/relationships`, `GET /datasets/{id}/anomalies`, `GET /datasets/{id}/temporal`, `GET /datasets/{id}/business`, `POST /datasets/{id}/diagnostics` | Statistical, relationship, anomaly, temporal, BI, and root-cause engines |
| Predictive ML | `GET /datasets/{id}/ml/feasibility`, `POST /datasets/{id}/ml/train`, `POST /datasets/{id}/ml/unsupervised`, `GET /datasets/{id}/ml/explain`, `POST /datasets/{id}/forecast` | Feasibility, supervised leaderboard, clustering/PCA, explainability, forecasting |
| Decision | `POST /datasets/{id}/decision/simulate`, `POST /datasets/{id}/decision/optimize`, `GET /datasets/{id}/decision/trust` | What-if Monte Carlo, LP allocation, Trust Gates |
| AI & Reports | `POST /datasets/{id}/ai/query`, `POST /datasets/{id}/reports/export` | Grounded AI Analyst + DuckDB SQL, `pdf`/`html`/`json`/`csv`/`xlsx` export |
| Jobs | `GET /jobs`, `GET /jobs/{job_id}`, `POST /jobs/{job_id}/cancel` | Background task status & cancellation |

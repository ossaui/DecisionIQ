# DecisionIQ — Feature Parity Checklist

**Purpose:** Define what "no regression" means for the Next.js migration and the ECharts removal.
**How to use:** Each row is a behavior that exists today. The "Current" column records the evidence. The "Migrated" column is filled during the migration. A row is complete only when the migrated behavior is verified against the unchanged FastAPI backend.
**Status values:** `Exists` (verified in the current code), `Not started`, `In progress`, `Verified`, `Blocked`, `Dropped` (with approval).

> This checklist does not add features. It records what the repository does today.

---

## 1. Backend Engines and Contracts

The backend must not change during the frontend migration. These rows are regression guards.

| ID | Capability | Current | Evidence | Migrated |
|---|---|---|---|---|
| B01 | CSV ingestion with encoding, delimiter, and header detection | Exists | `src/decisioniq/ingestion/universal_loader.py` | ☐ |
| B02 | Multi-sheet Excel ingestion | Exists | `universal_loader.py`, `openpyxl` | ☐ |
| B03 | Parquet ingestion | Exists | `universal_loader.py` | ☐ |
| B04 | JSON/NDJSON ingestion | Exists | `universal_loader.py` | ☐ |
| B05 | SQLite ingestion | Exists | `universal_loader.py` | ☐ |
| B06 | Read-only SQL connection ingestion | Exists | `universal_loader.py` | ☐ |
| B07 | SHA-256 raw file hashing and preservation | Exists | `universal_loader.py`, `store.py` | ☐ |
| B08 | Schema fingerprinting | Exists | `compute_schema_fingerprint`, `store.py` | ☐ |
| B09 | Semantic role inference with confidence and evidence | Exists | `src/decisioniq/semantic/classifier.py` | ☐ |
| B10 | Semantic overrides persisted per dataset | Exists | `PUT /semantic/overrides`, `store.py` | ☐ |
| B11 | 7-dimension data quality scoring | Exists | `src/decisioniq/validation/quality_scorer.py` | ☐ |
| B12 | Measured vs inferred proxy labeling | Exists | `quality_scorer.py`, `QualityPage` | ☐ |
| B13 | Data contract model and validation | Exists | `src/decisioniq/validation/contracts.py` | ☐ |
| B14 | Schema validation | Exists | `src/decisioniq/validation/schema.py` | ☐ |
| B15 | Constraint validation | Exists | `src/decisioniq/validation/constraints.py` | ☐ |
| B16 | Contextual business rules (retail, banking, manufacturing) | Exists | `src/decisioniq/validation/contextual_rules.py`, `configs/business_rules/` | ☐ |
| B17 | Auditable rule exceptions | Exists | `RuleExceptionManager`, `POST /validation/exceptions` | ☐ |
| B18 | Consistency and reconciliation engine | Exists | `src/decisioniq/consistency/engine.py` | ☐ |
| B19 | Reversible transformation preview | Exists | `TransformationPipeline.preview`, `POST /transform/preview` | ☐ |
| B20 | Transformation apply with new version | Exists | `POST /transform/apply`, `store.add_version` | ☐ |
| B21 | Version rollback | Exists | `POST /versions/{vid}/rollback` | ☐ |
| B22 | Drift: PSI, KS, Wasserstein, JS divergence | Exists | `src/decisioniq/validation/drift.py` | ☐ |
| B23 | Structural profiling | Exists | `src/decisioniq/profiling/structural.py` | ☐ |
| B24 | Statistical profiling | Exists | `src/decisioniq/profiling/statistical.py` | ☐ |
| B25 | Missing-value profiling | Exists | `src/decisioniq/profiling/missing.py` | ☐ |
| B26 | Outlier profiling (IQR, z-score, MAD) | Exists | `src/decisioniq/profiling/outliers.py` | ☐ |
| B27 | Relationship profiling (Pearson, Spearman, Kendall, Cramér's V) | Exists | `src/decisioniq/profiling/relationships.py` | ☐ |
| B28 | Temporal profiling and change points | Exists | `src/decisioniq/profiling/temporal.py` | ☐ |
| B29 | Multicollinearity (VIF) | Exists | `src/decisioniq/profiling/multicollinearity.py` | ☐ |
| B30 | Advanced statistics: bootstrap CIs, group tests, effect sizes | Exists | `src/decisioniq/profiling/advanced_stats.py` | ☐ |
| B31 | Feature intelligence and target leakage screening | Exists | `src/decisioniq/profiling/feature_intelligence.py` | ☐ |
| B32 | Anomaly intelligence (Isolation Forest, LOF, robust distance) | Exists | `src/decisioniq/profiling/anomaly_intelligence.py` | ☐ |
| B33 | Temporal intelligence | Exists | `src/decisioniq/profiling/temporal_intelligence.py` | ☐ |
| B34 | Business KPIs for retail, banking, manufacturing, generic | Exists | `src/decisioniq/business/engine.py`, `configs/industries/` | ☐ |
| B35 | Diagnostic root-cause engine | Exists | `src/decisioniq/business/diagnostics.py` | ☐ |
| B36 | ML feasibility and leakage gates | Exists | `src/decisioniq/ml/studio.py` | ☐ |
| B37 | Leak-free preprocessing pipelines | Exists | `ml/studio.py` | ☐ |
| B38 | Baseline and tree/boosting leaderboard | Exists | `ml/studio.py` | ☐ |
| B39 | Model cards | Exists | `ml/studio.py` | ☐ |
| B40 | Forecasting with 80%/95% intervals | Exists | `src/decisioniq/ml/forecasting.py` | ☐ |
| B41 | Permutation importance, PDP, local explanations, fairness | Exists | `src/decisioniq/ml/explainability.py` | ☐ |
| B42 | What-if and Monte Carlo simulation | Exists | `src/decisioniq/decision/studio.py` | ☐ |
| B43 | Tornado sensitivity | Exists | `decision/studio.py` | ☐ |
| B44 | HiGHS LP resource allocation | Exists | `decision/studio.py` | ☐ |
| B45 | Decision trust gates and perturbation tests | Exists | `decision/studio.py` | ☐ |
| B46 | AI Analyst deterministic synthesis | Exists | `src/decisioniq/ai/analyst.py` | ☐ |
| B47 | Read-only DuckDB SQL with guardrails | Exists | `ai/analyst.py` | ☐ |
| B48 | Optional LLM polish via environment variables | Exists | `ai/analyst.py` | ☐ |
| B49 | PDF, HTML, XLSX, CSV, JSON report export | Exists | `src/decisioniq/reporting/generator.py` | ☐ |
| B50 | Background jobs and cancellation | Exists | `src/decisioniq/storage/jobs.py`, `/jobs` | ☐ |
| B51 | Saved views | Exists | `GET/POST /datasets/{id}/views` | ☐ |
| B52 | Health check | Exists | `GET /health` | ☐ |
| B53 | OpenAPI docs at `/docs` and `/redoc` | Exists | FastAPI defaults | ☐ |

---

## 2. API Endpoints

All 48 endpoints must remain reachable with the same method, path, request shape, and response shape. The frontend client wraps 45 of them; the other three are listed for completeness.

| ID | Method | Path | Current | Frontend client | Migrated |
|---|---|---|---|---|---|
| A01 | GET | `/api/v1/health` | Exists | Yes | ☐ |
| A02 | GET | `/api/v1/benchmarks` | Exists | Yes | ☐ |
| A03 | GET | `/api/v1/projects` | Exists | Yes | ☐ |
| A04 | POST | `/api/v1/projects` | Exists | Yes | ☐ |
| A05 | GET | `/api/v1/datasets` | Exists | Yes | ☐ |
| A06 | GET | `/api/v1/datasets/{id}` | Exists | Yes | ☐ |
| A07 | POST | `/api/v1/datasets/upload` | Exists | Yes | ☐ |
| A08 | POST | `/api/v1/datasets/demo/{key}` | Exists | Yes | ☐ |
| A09 | PATCH | `/api/v1/datasets/{id}/industry` | Exists | Yes | ☐ |
| A10 | POST | `/api/v1/datasets/{id}/analyze` | Exists | Yes | ☐ |
| A11 | GET | `/api/v1/datasets/{id}/preview` | Exists | Yes | ☐ |
| A12 | GET | `/api/v1/datasets/{id}/columns/{col}/inspect` | Exists | Yes | ☐ |
| A13 | GET | `/api/v1/datasets/{id}/semantic` | Exists | Yes | ☐ |
| A14 | PUT | `/api/v1/datasets/{id}/semantic/overrides` | Exists | Yes | ☐ |
| A15 | GET | `/api/v1/datasets/{id}/profiling` | Exists | Yes | ☐ |
| A16 | GET | `/api/v1/datasets/{id}/statistics` | Exists | Yes | ☐ |
| A17 | GET | `/api/v1/datasets/{id}/quality` | Exists | Yes | ☐ |
| A18 | GET | `/api/v1/datasets/{id}/contract` | Exists | Yes | ☐ |
| A19 | PUT | `/api/v1/datasets/{id}/contract` | Exists | Yes | ☐ |
| A20 | PUT | `/api/v1/datasets/{id}/rules` | Exists | Yes | ☐ |
| A21 | GET | `/api/v1/datasets/{id}/validation` | Exists | Yes | ☐ |
| A22 | POST | `/api/v1/datasets/{id}/validation/exceptions` | Exists | Yes | ☐ |
| A23 | GET | `/api/v1/datasets/{id}/consistency` | Exists | Yes | ☐ |
| A24 | POST | `/api/v1/datasets/{id}/transform/preview` | Exists | Yes | ☐ |
| A25 | POST | `/api/v1/datasets/{id}/transform/apply` | Exists | Yes | ☐ |
| A26 | POST | `/api/v1/datasets/{id}/versions/{vid}/rollback` | Exists | Yes | ☐ |
| A27 | GET | `/api/v1/datasets/{id}/drift` | Exists | Yes | ☐ |
| A28 | GET | `/api/v1/datasets/{id}/relationships` | Exists | Yes | ☐ |
| A29 | GET | `/api/v1/datasets/{id}/anomalies` | Exists | Yes | ☐ |
| A30 | GET | `/api/v1/datasets/{id}/temporal` | Exists | Yes | ☐ |
| A31 | GET | `/api/v1/datasets/{id}/business` | Exists | Yes | ☐ |
| A32 | POST | `/api/v1/datasets/{id}/diagnostics` | Exists | Yes | ☐ |
| A33 | GET | `/api/v1/datasets/{id}/ml/feasibility` | Exists | Yes | ☐ |
| A34 | POST | `/api/v1/datasets/{id}/ml/train` | Exists | Yes | ☐ |
| A35 | POST | `/api/v1/datasets/{id}/ml/unsupervised` | Exists | Yes | ☐ |
| A36 | GET | `/api/v1/datasets/{id}/ml/experiments` | Exists | Yes | ☐ |
| A37 | GET | `/api/v1/datasets/{id}/ml/explain` | Exists | Yes | ☐ |
| A38 | POST | `/api/v1/datasets/{id}/forecast` | Exists | Yes | ☐ |
| A39 | POST | `/api/v1/datasets/{id}/decision/simulate` | Exists | Yes | ☐ |
| A40 | POST | `/api/v1/datasets/{id}/decision/optimize` | Exists | Yes | ☐ |
| A41 | GET | `/api/v1/datasets/{id}/decision/trust` | Exists | Yes | ☐ |
| A42 | POST | `/api/v1/datasets/{id}/ai/query` | Exists | Yes | ☐ |
| A43 | POST | `/api/v1/datasets/{id}/reports/export` | Exists | Yes | ☐ |
| A44 | GET | `/api/v1/datasets/{id}/views` | Exists | No | ☐ |
| A45 | POST | `/api/v1/datasets/{id}/views` | Exists | No | ☐ |
| A46 | GET | `/api/v1/jobs` | Exists | Yes | ☐ |
| A47 | GET | `/api/v1/jobs/{id}` | Exists | No | ☐ |
| A48 | POST | `/api/v1/jobs/{id}/cancel` | Exists | Yes | ☐ |

**Contract checks to add:**

- [ ] Response status codes match.
- [ ] Error bodies use `{detail: ...}`.
- [ ] `_json_safe` behavior is preserved (no NaN, no Infinity, timestamps as ISO strings).
- [ ] Multipart upload field names match (`file`, `project_id`, `industry`, `sheet_name`, `auto_analyze`).
- [ ] Report export `Content-Disposition` filename pattern is preserved.

---

## 3. Frontend Pages

Each page must exist at a route, render the same data, and keep the same primary actions.

| ID | Page | Route | Current | Key behaviors to preserve | Migrated |
|---|---|---|---|---|---|
| P01 | Overview | `/overview` | Exists | Demo launchers, KPI strip, quality chart, business KPIs, top anomalies, next actions | ☐ |
| P02 | Projects | `/projects` | Exists | Create project, list projects and their datasets | ☐ |
| P03 | Datasets | `/datasets` | Exists | Drag-and-drop upload, demo launchers, dataset list, semantic role editing, save overrides | ☐ |
| P04 | Explorer | `/explorer` | Exists | Column list, distribution chart, quantiles, semantic role, outlier count, paginated grid, search, filter, sort, CSV export | ☐ |
| P05 | Quality | `/quality` | Exists | 7 dimension cards, measured vs proxy labels, grade | ☐ |
| P06 | Contracts | `/contracts` | Exists | Schema/constraint/business summaries, contextual triage, exception registration, contract editor, save and re-validate | ☐ |
| P07 | Consistency | `/consistency` | Exists | Issue list, transformation selector, preview, apply, version history, rollback | ☐ |
| P08 | Anomalies | `/anomalies` | Exists | Method counts, score filter, anomaly cards | ☐ |
| P09 | Drift | `/drift` | Exists | Numeric drift table, severity, not-applicable state | ☐ |
| P10 | Statistics | `/statistics` | Exists | Numeric summary matrix, group comparisons | ☐ |
| P11 | Missing | `/missing` | Exists | Missingness table, severity, recommendation | ☐ |
| P12 | Relationships | `/relationships` | Exists | Pearson heatmap, click-to-inspect, force network | ☐ |
| P13 | Temporal | `/temporal` | Exists | Observed + rolling mean line chart, trend, change point, readiness | ☐ |
| P14 | Business | `/business` | Exists | KPI cards with formula, value, limitations | ☐ |
| P15 | Diagnostics | `/diagnostics` | Exists | Metric/dimension selectors, driver analysis, findings, segment bar chart | ☐ |
| P16 | ML Studio | `/ml-studio` | Exists | Feasibility, train, leaderboard, feature importance, ROC/actual-vs-predicted, clustering/PCA | ☐ |
| P17 | Forecasting | `/forecasting` | Exists | Date/value/frequency/horizon controls, forecast chart with intervals | ☐ |
| P18 | Explainability | `/explainability` | Exists | Permutation importance, local explanation, model card | ☐ |
| P19 | Decision Studio | `/decision-studio` | Exists | Sliders, budget, simulate, optimize, tornado chart, allocation chart | ☐ |
| P20 | Decision Trust | `/decision-trust` | Exists | Trust gates, stability score, perturbation tests | ☐ |
| P21 | AI Analyst | `/ai-analyst` | Exists | Presets, free-text question, SQL result table, citations | ☐ |
| P22 | Reports | `/reports` | Exists | Audience selector, JSON preview, five download formats | ☐ |
| P23 | Benchmark | `/benchmark` | Exists | Benchmark cards | ☐ |
| P24 | Docs | `/docs` | Exists | Static guide and methodology notes | ☐ |

---

## 4. Shell and Global Behaviors

| ID | Behavior | Current | Evidence | Migrated |
|---|---|---|---|---|
| S01 | Sticky header | Exists | `AppShell.tsx` | ☐ |
| S02 | Sidebar with 6 groups | Exists | `CommandPalette.tsx` `NAV_GROUPS` | ☐ |
| S03 | Dataset selector | Exists | `AppShell.tsx` | ☐ |
| S04 | Version selector | Exists | `AppShell.tsx` | ☐ |
| S05 | Industry adapter selector | Exists | `AppShell.tsx` | ☐ |
| S06 | Run Pipeline button | Exists | `AppShell.tsx` | ☐ |
| S07 | Upload Data button | Exists | `AppShell.tsx` | ☐ |
| S08 | Theme toggle | Exists | `AppShell.tsx`, `workspace.tsx` | ☐ |
| S09 | Theme persistence (`diq_theme`) | Exists | `workspace.tsx` | ☐ |
| S10 | Page persistence (`diq_page`) | Exists | `workspace.tsx` | ☐ |
| S11 | Dataset persistence (`diq_dataset_id`) | Exists | `workspace.tsx` | ☐ |
| S12 | Onboarding persistence (`diq_onboarded`) | Exists | `workspace.tsx`, `AppShell.tsx` | ☐ |
| S13 | Command palette (Ctrl+K) | Exists | `workspace.tsx`, `CommandPalette.tsx` | ☐ |
| S14 | Command palette dataset switch | Exists | `CommandPalette.tsx` | ☐ |
| S15 | Command palette theme toggle | Exists | `CommandPalette.tsx` | ☐ |
| S16 | Context and evidence drawer | Exists | `AppShell.tsx` | ☐ |
| S17 | Context drawer from heatmap click | Exists | `AnalyticsPages.tsx` | ☐ |
| S18 | Toast stack | Exists | `workspace.tsx`, `AppShell.tsx` | ☐ |
| S19 | Demo mode banner | Exists | `AppShell.tsx` | ☐ |
| S20 | First-launch onboarding modal | Exists | `AppShell.tsx` | ☐ |
| S21 | Global column search in header | Exists | `AppShell.tsx`, `ExplorerPage.tsx` | ☐ |
| S22 | Responsive sidebar (mobile toggle) | Exists | `AppShell.tsx` | ☐ |
| S23 | Light and dark theme tokens | Exists | `tailwind.config.js`, `index.css` | ☐ |
| S24 | Material Symbols icons | Exists | `index.html`, components | ☐ |
| S25 | Google Fonts | Exists | `index.html` | ☐ |

---

## 5. Charts and Visualizations

This is the ECharts replacement checklist. Each row must render with the same data and interactions.

| ID | Chart | Page | Current type | Interaction | Migrated |
|---|---|---|---|---|---|
| C01 | Data quality dimensions | Overview | Horizontal bar | Tooltip | ☐ |
| C02 | Column distribution | Explorer | Bar | Tooltip, rotated labels | ☐ |
| C03 | Pearson correlation heatmap | Relationships | Heatmap | Tooltip, click opens context drawer | ☐ |
| C04 | Feature relationship network | Relationships | Force-directed graph | Tooltip, roam, node labels | ☐ |
| C05 | Temporal series + rolling mean | Temporal | Line (2 series) | Tooltip, legend, zoom | ☐ |
| C06 | Segment drivers | Diagnostics | Bar | Tooltip, rotated labels | ☐ |
| C07 | Feature importance | ML Studio | Horizontal bar | Tooltip | ☐ |
| C08 | ROC curve | ML Studio | Line (2 series) | Tooltip | ☐ |
| C09 | Actual vs predicted | ML Studio | Scatter | Tooltip | ☐ |
| C10 | PCA clusters | ML Studio | Scatter | Tooltip, color by cluster | ☐ |
| C11 | Forecast with intervals | Forecasting | Line (4 series) | Tooltip, legend | ☐ |
| C12 | Permutation importance | Explainability | Horizontal bar | Tooltip | ☐ |
| C13 | Sensitivity tornado | Decision Studio | Horizontal bar | Tooltip | ☐ |
| C14 | LP allocation | Decision Studio | Bar (2 series) | Tooltip, legend | ☐ |
| C15 | Chart PNG export | All EChartBox charts | Canvas export | Button downloads PNG | ☐ |

**Chart acceptance:**

- [ ] Each chart renders with the manufacturing demo dataset.
- [ ] Each chart renders with a dataset that has no numeric columns (honest state, no crash).
- [ ] Charts resize with the container.
- [ ] Charts render in light and dark themes.
- [ ] The heatmap click passes the same evidence text to the context drawer.
- [ ] The network handles zero edges with an honest state.
- [ ] The forecast chart handles a not-applicable response.
- [ ] PNG export works, or its removal is approved and documented.

---

## 6. Legacy Dashboard

| ID | Behavior | Current | Evidence | Migrated |
|---|---|---|---|---|
| L01 | Static "Intelligence Studio" page | Exists | `dashboard/index.html` (generated) | ☐ |
| L02 | Build script from profiling reports | Exists | `scripts/build_dashboard.py` | ☐ |
| L03 | Embedded ECharts bundle | Exists | `dashboard/assets/echarts.min.js` | ☐ |
| L04 | Bar, pie, boxplot, line, heatmap charts | Exists | `dashboard/assets/studio.js` | ☐ |
| L05 | Embedded Lucide icons | Exists | `dashboard/assets/lucide.min.js` | ☐ |
| L06 | Offline single-file output | Exists | `scripts/build_dashboard.py` | ☐ |

**Decision required:** rebuild with the new chart library, retire the dashboard, or archive it. Record the decision in `docs/migration-plan.md` (D3).

---

## 7. Operational Parity

| ID | Behavior | Current | Evidence | Migrated |
|---|---|---|---|---|
| O01 | Single-server mode: FastAPI serves the UI at `/` | Exists | `StaticFiles` mount in `api/main.py` | ☐ |
| O02 | Separate dev servers: Vite 5175 + FastAPI 8000 | Exists | `vite.config.ts`, README | ☐ |
| O03 | `/api` proxy in dev | Exists | `vite.config.ts` | ☐ |
| O04 | Docker multi-stage build | Exists | `Dockerfile` | ☐ |
| O05 | Docker Compose single service | Exists | `docker-compose.yml` | ☐ |
| O06 | Health check at `/api/v1/health` | Exists | `Dockerfile`, `api/main.py` | ☐ |
| O07 | CI backend tests | Exists | `.github/workflows/ci.yml` | ☐ |
| O08 | CI frontend build | Exists | `.github/workflows/ci.yml` | ☐ |
| O09 | Environment configuration via `.env` | Exists | `.env.example`, `python-dotenv` | ☐ |
| O10 | CORS origins from environment | Exists | `api/main.py` | ☐ |
| O11 | SQLite metadata persistence | Exists | `store.py` | ☐ |
| O12 | Parquet version snapshots | Exists | `store.py` | ☐ |
| O13 | Raw upload preservation | Exists | `universal_loader.py` | ☐ |
| O14 | Background job manager (3 workers) | Exists | `jobs.py` | ☐ |

---

## 8. Security Behaviors to Preserve or Improve

| ID | Behavior | Current | Evidence | Migrated |
|---|---|---|---|---|
| SEC01 | Filename sanitization | Exists | `api/main.py` upload handler | ☐ |
| SEC02 | Upload size limit | Exists | `max_file_size_mb` | ☐ |
| SEC03 | Extension allowlist | Exists | `loader.supported_formats` | ☐ |
| SEC04 | Raw file hashing | Exists | `universal_loader.py` | ☐ |
| SEC05 | AI SQL single-statement check | Exists | `analyst.py` | ☐ |
| SEC06 | AI SQL SELECT/WITH allowlist | Exists | `analyst.py` | ☐ |
| SEC07 | AI SQL keyword blocklist | Exists | `analyst.py` | ☐ |
| SEC08 | AI SQL row limit | Exists | `LIMIT 100` wrapper | ☐ |
| SEC09 | Prompt-injection pattern check | Exists | `analyst.py` | ☐ |
| SEC10 | No pickle persistence of ML artifacts | Exists | `api/main.py` comment and cache | ☐ |
| SEC11 | JSON-safe NaN/Infinity handling | Exists | `_json_safe` | ☐ |
| SEC12 | Authentication | **Missing** | No auth code | ☐ (decision D4) |
| SEC13 | Rate limiting | **Missing** | No middleware | ☐ (hardening) |
| SEC14 | Security headers | **Missing** | No middleware | ☐ (hardening) |
| SEC15 | Non-root container user | **Missing** | `Dockerfile` | ☐ (hardening) |
| SEC16 | Python dependency lock | **Missing** | `pyproject.toml`, `requirements.txt` | ☐ (decision D6) |

---

## 9. Honest States

The current UI deliberately shows "not applicable" or "insufficient data" instead of fabricating results. These states must survive the migration.

| ID | State | Current | Evidence | Migrated |
|---|---|---|---|---|
| H01 | No dataset selected | Exists | `HonestStateCard` usage across pages | ☐ |
| H02 | Temporal not applicable (no datetime) | Exists | `TemporalPage`, `ForecastingPage` | ☐ |
| H03 | ML not feasible | Exists | `MLStudioPage`, `checkMLFeasibility` | ☐ |
| H04 | Drift not applicable (fewer than 2 versions) | Exists | `DriftPage`, `GET /drift` | ☐ |
| H05 | Relationship not applicable (insufficient columns) | Exists | `RelationshipsPage` | ☐ |
| H06 | Explainability not applicable (no trained model) | Exists | `ExplainabilityPage` | ☐ |
| H07 | Quality dimension not applicable | Exists | `QualityPage` | ☐ |
| H08 | Business KPI not applicable | Exists | `BusinessPage` | ☐ |
| H09 | Anomaly module pending | Exists | `AnomaliesPage` | ☐ |
| H10 | Report export error | Exists | `ReportsPage` toast | ☐ |

---

## 10. Sign-Off

| Area | Owner | Date | Result |
|---|---|---|---|
| Backend regression | | | |
| Shell and navigation | | | |
| Data and trust pages | | | |
| Analytics and predictive pages | | | |
| Decision and resource pages | | | |
| Charts | | | |
| Legacy dashboard decision | | | |
| Security review | | | |
| Operational cutover | | | |

**Parity is complete when:** every row is `Verified` or `Dropped` with written approval, the backend suite passes, the frontend build passes, and the manual side-by-side review is signed off.

---

## 11. Phase 2 verification (2026-12-15)

Phase 2 ported the frontend to Next.js. The backend was not changed. The table below records what was actually checked.

| Area | Phase 2 status | Evidence |
|---|---|---|
| B01–B53 backend engines | **Preserved** | Backend code unchanged. `pytest tests -q` -> 202 passed. |
| A01–A48 API endpoints | **Preserved** | Paths and payloads unchanged. The new client wraps all 48. Live health, quality, decision, report, and AI calls returned 200. |
| P01–P24 pages | **In progress** | All 24 route components exist and the build passes. Browser checks covered Overview, Datasets, Explorer, Relationships, and Decision Studio. |
| S01–S25 shell | **In progress** | Shell, selectors, theme, onboarding, toasts, command palette, and context drawer are ported. Theme persistence, Ctrl+K, and the 390 px layout were checked. |
| C01 quality bar | **Verified** | Recharts chart rendered on Overview with the active dataset. |
| C02–C15 other charts | **In progress** | ECharts wrapper retained. Relationships rendered 2 canvases. Decision Studio rendered the tornado after simulation. |
| C15 PNG export | **In progress** | The wrapper keeps the PNG button. It was not clicked in Phase 2. |
| L01–L06 legacy dashboard | **Deferred** | `dashboard/` is unchanged. Decision D3 is open. |
| O01–O14 operations | **In progress** | Static export, Dockerfile, CI, and CORS updated. Docker and CI were not run locally. |
| SEC01–SEC11 existing controls | **Preserved** | Backend upload, SQL, and JSON-safety code unchanged. |
| SEC12–SEC16 missing controls | **Open** | No auth, rate limit, security headers, non-root container user, or Python lock. |
| H01–H10 honest states | **Preserved** | Page components were reused. Not every state was exercised in a browser. |

### 11.1 Phase 2 test log

| Check | Command | Result |
|---|---|---|
| Backend regression | `.venv/Scripts/python.exe -m pytest tests -q` | 202 passed, 2 warnings in 12.47s |
| Next.js build | `cd frontend-next && npm run build` | Passed. 27 static pages. |
| Strict TypeScript | `cd frontend-next && npm run typecheck` | Passed. |
| Route manifest | `cd frontend-next && npm run test:routes` | 2 passed. 24 routes. |
| Live report export | `POST /api/v1/datasets/{id}/reports/export` | 200, `application/pdf`, 39,711 bytes. |
| Live AI query | `POST /api/v1/datasets/{id}/ai/query` | 200, deterministic answer, no LLM key. |
| Responsive layout | 390 × 844 browser viewport | No horizontal overflow. |

### 11.2 What is still required for full parity

- Open all 24 routes in a browser and record the result.
- Upload a CSV and an Excel file through the new UI.
- Exercise contract save, transform apply, rollback, ML training, forecasting, and all report formats.
- Compare the old and new UI side by side in light and dark themes.
- Replace ECharts and verify every chart again.
- Run Docker and CI.

See `docs/phase-2-report.md` for the full report.

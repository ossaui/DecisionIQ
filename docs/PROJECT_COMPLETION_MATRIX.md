# DecisionIQ — Project Completion Matrix

| Module | Implementation Status | Test Status | UI Integration | Evidence | Limitations |
|---|---|---|---|---|---|
| Universal Ingestion | Implemented | Tested (pytest) | Integrated (`DatasetsPage`) | `universal_loader.py`, `test_platform_engines.py` | Large `.xlsx` files use `openpyxl` (~88s for 525k rows) |
| Semantic Intelligence | Implemented | Tested (pytest) | Integrated (`DatasetsPage`, `ExplorerPage`) | `semantic/classifier.py`, `PUT /semantic/overrides` | Heuristic inference; requires analyst review for low confidence |
| Data Contracts & Schema | Implemented | Tested (pytest) | Integrated (`ContractsPage`) | `contracts.py`, `schema.py`, `test_retail_contextual_and_schema.py` | Cross-table FK checks require multi-dataset registration |
| Contextual Validation | Implemented | Tested (pytest) | Integrated (`ContractsPage`) | `contextual_rules.py`, `RuleExceptionManager` | Domain heuristics tailored for retail/banking/mfg + generic |
| Data Quality (7D) | Implemented | Tested (pytest) | Integrated (`QualityPage`, `OverviewPage`) | `quality_scorer.py` | Accuracy is proxy-only without external ground truth |
| Consistency & Transforms | Implemented | Tested (pytest) | Integrated (`ConsistencyPage`) | `consistency/engine.py`, `transformation/pipeline.py` | Parquet snapshots stored locally in `data/processed/` |
| Drift Monitoring | Implemented | Tested (pytest) | Integrated (`DriftPage`) | `validation/drift.py`, `test_drift.py` | Requires >= 2 dataset versions |
| Statistical & Feature Intel | Implemented | Tested (pytest) | Integrated (`StatisticsPage`, `RelationshipsPage`) | `advanced_stats.py`, `feature_intelligence.py` | Observational tests; no causal claims |
| Anomaly & Temporal Intel | Implemented | Tested (pytest) | Integrated (`AnomaliesPage`, `TemporalPage`) | `anomaly_intelligence.py`, `temporal_intelligence.py` | Marks `not_applicable` when no datetime column exists |
| Business & Diagnostics | Implemented | Tested (pytest) | Integrated (`BusinessPage`, `DiagnosticsPage`) | `business/engine.py`, `business/diagnostics.py` | Unsupported KPIs (e.g. margin without cost) marked `not_applicable` |
| ML Studio, Forecast, XAI | Implemented | Tested (pytest) | Integrated (`MLStudioPage`, `ForecastingPage`, `ExplainabilityPage`) | `ml/studio.py`, `forecasting.py`, `explainability.py` | `shap` optional; uses permutation/perturbation fallback when absent |
| Decision Studio & Trust | Implemented | Tested (pytest) | Integrated (`DecisionStudioPage`, `DecisionTrustPage`) | `decision/studio.py` (HiGHS LP + Monte Carlo + Trust Gates) | Simulated projections depend on user assumptions |
| Grounded AI Analyst | Implemented | Tested (pytest) | Integrated (`AIAnalystPage`) | `ai/analyst.py` (DuckDB read-only SQL + deterministic) | Optional LLM polish requires `DECISIONIQ_LLM_API_KEY` |
| Automated Reporting | Implemented | Tested (pytest) | Integrated (`ReportsPage`) | `reporting/generator.py` (`pdf`, `html`, `xlsx`, `csv`, `json`) | PDF rendered via `matplotlib.backends.backend_pdf` |
| React Frontend & API | Implemented | Built (`tsc` + `vite`) & API E2E tested | Full SPA (`frontend/src/`) | `npm run build` + `test_api_e2e.py` | Live interactive browser click-through not yet run in Playwright |
| Docker & CI | Implemented | Config validated | N/A | `Dockerfile`, `docker-compose.yml`, `.github/workflows/ci.yml` | Container build not executed in local sandbox |

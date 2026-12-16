# Phase 3 — Visualization Migration and Apache ECharts Removal

**Date:** 2026-12-16
**Branch:** `migration/nextjs-connectors`
**Status:** Completed. Phase 4 has not started.

## 1. Goal

Remove Apache ECharts from the repository runtime, replace the 14 old ECharts charts with a reusable visualization layer, add provider-independent analytical contracts, prepare BI exports for Grafana OSS and Apache Superset, and verify numerical parity and large-dataset behavior.

The FastAPI engines remain the source of truth. No statistical metric is recomputed in the browser.

## 2. Before and After

| Area | Before | After |
|---|---|---|
| Chart wrapper | `frontend-next/components/charts/EChartBox.tsx` imported `echarts` | Deleted. All charts use Recharts or native SVG/HTML components. |
| Quality chart | `components/charts/QualityBarChart.tsx` (Recharts) | Deleted. Replaced by `HorizontalBarChart` with tooltip, truth table, CSV/JSON export, and fullscreen. |
| ECharts dependency | `echarts` 5.6.0 in `frontend-next`, `frontend`, and bundled in `dashboard` | Removed from `frontend-next/package.json` and `package-lock.json`. Old `frontend/` and `dashboard/` were retired. |
| Old Vite app | `frontend/` | Deleted (D3). Available in git history for rollback. |
| Legacy static dashboard | `dashboard/` and `scripts/build_dashboard.py` | Deleted (D3). Available in git history for rollback. |
| Chart exports | ECharts canvas PNG download | CSV, JSON, fullscreen, and paginated data table in every chart container. PNG export is retired and documented. |
| Canonical analytical contract | Not present | `src/decisioniq/analytics/` with Pydantic schemas, builders, exporters; additive `/analytics/*` routes. |
| Inspect histogram | Client read legacy `distribution` bins only | Backend adds `distribution_bins` and `distribution_metadata` (bin edges, method, observation counts, truncation, `other_count`); legacy fields are unchanged. |

After migration, `git grep -n EChartBox` and `git grep -n "from 'echarts'"` find no runtime usage. Historical migration documents and the architecture audit may still mention ECharts as history.

## 3. Decisions

| ID | Decision | Result |
|---|---|---|
| D1 | Keep Next.js static export served by FastAPI. | Unchanged. FastAPI now mounts only `frontend-next/out`; the legacy `frontend/dist` fallback was removed. |
| D2 | Recharts for conventional charts; native SVG/HTML for specialized statistical charts. | Applied: Recharts for histogram, temporal, forecast, ROC, scatter, allocation; native SVG for box plot and relationship network; HTML/CSS range bars and horizontal bars elsewhere. |
| D3 | Retire legacy `frontend/` and `dashboard/` instead of maintaining a second ECharts stack. | Executed. `frontend/`, `dashboard/`, and `scripts/build_dashboard.py` are deleted. Rollback is through git history. |
| D4 | No authentication in Phase 3; trusted local mode. | Unchanged. |
| D5 | Prepare Grafana OSS and Apache Superset only. No connector deployment, no raw dataset publication. | Applied and documented in `docs/bi-integration-readiness.md`. |

## 4. Chart Migration Inventory

IDs C01–C15 match `docs/feature-parity-checklist.md`. Added charts cover backend data that had no chart before.

| ID | Chart | Page | New implementation | Data adapter |
|---|---|---|---|---|
| C01 | Data quality dimensions | Overview / Quality | `HorizontalBarChart` (HTML/CSS) | `adaptQualityBars` |
| C02 | Column distribution | Explorer | `HistogramChart` (Recharts; categorical delegates to `HorizontalBarChart`) | `adaptHistogram` |
| C03 | Pearson correlation heatmap | Relationships | `CorrelationHeatmap` (HTML/CSS grid) with column-count filter | `adaptCorrelationMatrix` |
| C04 | Feature relationship network | Relationships | `RelationshipNetworkChart` (native SVG, deterministic force layout, pan/zoom) | `adaptRelationshipNetwork` |
| C05 | Temporal series + rolling mean | Temporal | `TemporalSeriesChart` (Recharts, change-point line, brush zoom) | `adaptTemporalSeries` |
| C06 | Segment drivers | Diagnostics | `HorizontalBarChart` (sortable) | `adaptSegmentDrivers` |
| C07 | Feature importance | ML Studio | `HorizontalBarChart` (sortable) | `adaptFeatureImportance` |
| C08 | ROC curve | ML Studio | `RocCurveChart` (Recharts) | `adaptRocCurve` |
| C09 | Actual vs predicted | ML Studio | `ScatterPlot` (Recharts, identity line) | `adaptResidualScatter` |
| C10 | PCA clusters | ML Studio | `ScatterPlot` (Recharts, cluster colors and marker shapes) | `adaptPcaScatter` |
| C11 | Forecast with intervals | Forecasting | `ForecastChart` (Recharts composed chart, 80%/95% bands) | `adaptForecast` |
| C12 | Permutation importance | Explainability | `HorizontalBarChart` with error bars | `adaptPermutationImportance` |
| C13 | Sensitivity tornado | Decision Studio | `SensitivityTornado` (HTML/CSS range bars, proposed-outcome marker, tooltip) | `adaptSensitivity` |
| C14 | LP allocation | Decision Studio | `AllocationComparisonChart` (Recharts grouped bars) | `adaptAllocation` |
| C15 | PNG export | All charts | Retired. Replaced by CSV and JSON export for every chart plus fullscreen view. | `makeExportBundle` |
| C16 | Quantile box plot | Explorer | `BoxPlot` (native SVG) | `adaptBoxPlot` |
| C17 | Missing percentage by column | Missing-Value Intelligence | `HorizontalBarChart` (sortable) | `adaptMissingBars` |
| C18 | Validation flags by layer | Contracts & Validation | `HorizontalBarChart` (sortable) | `adaptValidationBars` |
| C19 | Numeric drivers | Diagnostics | `HorizontalBarChart` (sortable) | `adaptNumericDrivers` |
| C20 | Local prediction contributions | Explainability | `HorizontalBarChart` (sortable) | `adaptLocalContributions` |
| C21 | Perturbation stress tests | Decision Reliability | `HorizontalBarChart` with 5% threshold line | `adaptDecisionTrustPerturbations` |

C15 changed form: the old wrapper offered PNG. The prompt requires CSV/JSON export, fullscreen, and data tables, and does not require PNG. PNG export was removed with the ECharts canvas. This is recorded as a deliberate change.

## 5. Removed Files

- `frontend-next/components/charts/EChartBox.tsx`
- `frontend-next/components/charts/QualityBarChart.tsx`
- `frontend/` (legacy Vite app, package files, source, tests)
- `dashboard/` (legacy static dashboard assets and template, including `echarts.min.js`)
- `scripts/build_dashboard.py`

## 6. What Was Kept

- All `/api/v1` endpoints and their response shapes, except the additive inspect metadata fields.
- FastAPI statistical engines: profiler, validator, consistency, statistics, relationships, anomalies, temporal, ML, explainability, forecasting, decision studio, AI analyst, reporting.
- Next.js static export and DecisionIQ Precision visual tokens.
- Free and local-only dependency policy.

## 7. Rollback

Use git history on `migration/nextjs-connectors` before the Phase 3 commits. Each phase step is a separate commit (contracts, components, page migrations, ECharts removal, tests/tooling, performance/parity scripts, documentation) so an individual step can be reverted without reverting the whole phase.

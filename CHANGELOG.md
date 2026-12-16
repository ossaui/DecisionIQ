# Changelog

All notable changes to DecisionIQ are recorded here. The format follows a simple phase-based list.

## Phase 3 — Visualization migration and analytical contracts (2026-12-16)

### Added

- Provider-independent canonical analytical contract package `src/decisioniq/analytics/`:
  - Pydantic schemas (`AnalyticalRecord`, `AnalyticalTable`, `SamplingMetadata`, `SourceInfo`, `EntityDefinition`, `AnalyticalCatalog`, schema version `decisioniq.analytical.v1`).
  - Builders for 12 entities: `dataset_profile`, `column_statistics`, `missing_values`, `quality_dimensions`, `validation_findings`, `correlations`, `anomaly_summary`, `temporal_analysis`, `decision_sensitivity`, `decision_allocation`, `decision_trust`, `ml_experiments`.
  - JSON and flattened CSV exporters with dimension columns and spreadsheet formula-injection protection.
- Additive API routes:
  - `GET /api/v1/datasets/{id}/analytics/catalog`
  - `GET /api/v1/datasets/{id}/analytics/schema`
  - `GET /api/v1/datasets/{id}/analytics/entities/{entity}?format=json|csv`
- Inspect histogram metadata: `distribution_bins` and `distribution_metadata` (bin edges, method, observations, categorical truncation and `other_count`) while keeping the legacy `distribution` shape.
- Reusable frontend visualization layer:
  - TS canonical and chart types, adapters, runtime validators, formatters, semantic theme roles, CSV/JSON export helpers, and a 21-entry visualization registry.
  - `ChartContainer` with tooltip/error/empty/loading states, sampling disclosure, paginated data table, CSV/JSON export, and fullscreen dialog.
  - New components: `HorizontalBarChart`, `HistogramChart`, `BoxPlot`, `CorrelationHeatmap`, `RelationshipNetworkChart`, `TemporalSeriesChart`, `ForecastChart`, `ScatterPlot`, `RocCurveChart`, `SensitivityTornado`, `AllocationComparisonChart`.
- New charts beyond the old ECharts set: quantile box plot, missingness bars, validation flag bars, numeric drivers, local prediction contributions, perturbation stress tests.
- Frontend tooling and tests: ESLint flat config, Vitest + jsdom + Testing Library, 27 frontend tests, coverage of adapters, components, canonical validation, registry, and ECharts absence.
- Backend tests `tests/test_phase3_analytics_contract.py` (9 tests).
- Scripts: `scripts/verify_phase3_numerical_parity.py` and `scripts/benchmark_visualization.py`.
- Documentation: `docs/phase-3-visualization-migration.md`, `docs/visualization-architecture.md`, `docs/analytical-data-contracts.md`, `docs/bi-integration-readiness.md`, `docs/phase-3-verification-report.md`.

### Changed

- Migrated all 14 ECharts chart usages to the new visualization components across Overview, Explorer, Relationships, Temporal, Diagnostics, ML Studio, Forecasting, Explainability, Decision Studio, and Decision Reliability.
- Added dataset-change guards and adapter error handling so stale cross-dataset results and malformed responses do not render as data.
- Heavy chart components are loaded with `next/dynamic`.
- FastAPI now mounts only `frontend-next/out`; the legacy `frontend/dist` static fallback was removed.
- CI runs frontend lint and tests in addition to typecheck, build, and route checks.
- Updated README, dependency inventory, feature parity checklist, and migration plan decisions D2 and D3.

### Removed

- Apache ECharts from `frontend-next` (`echarts` dependency and lockfile entries) and deleted `components/charts/EChartBox.tsx`.
- `components/charts/QualityBarChart.tsx` (replaced by `HorizontalBarChart`).
- Legacy Vite app `frontend/`, legacy `dashboard/` (including bundled ECharts 5.6.1), and `scripts/build_dashboard.py` (decision D3).
- Chart PNG export from the ECharts wrapper. CSV/JSON export, fullscreen, and data tables are available on every migrated chart.

### Verification

- Backend: 211 passed, 2 non-fatal warnings.
- Frontend: lint clean, strict TypeScript clean, 27 Vitest tests passed, 2 route tests passed, production build passed (27 static routes).
- Numerical parity: 11 checks passed; Pearson correlation values, p-values, and significance flags matched the engine with 0.0 maximum coefficient difference.
- Performance: 500k-row synthetic benchmark held histogram to 15 bins (3.4 KB), preview to 100 returned rows, and temporal series to 180 points (14.8 KB). See `docs/phase-3-verification-report.md` for measured timings and limitations.

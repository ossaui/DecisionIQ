# Phase 3 Verification Report

**Date:** 2026-12-16
**Branch:** `migration/nextjs-connectors`
**Environment:** Local Windows, Python `.venv`, Node v26.2.0, npm 11.13.0

## 1. Commands and Results

| Check | Command | Result |
|---|---|---|
| Backend test suite | `.venv/Scripts/python.exe -m pytest tests -q` | **211 passed, 0 failed**, 2 warnings (NumPy 1.x optional modules; asyncio fixture loop scope), 48.36s |
| Phase 3 contract tests | `.venv/Scripts/python.exe -m pytest tests/test_phase3_analytics_contract.py -q` | **9 passed**, 0 failed, 46.72s |
| Frontend lint | `cd frontend-next && npm run lint` | **0 errors, 0 warnings** |
| Frontend typecheck | `cd frontend-next && npm run typecheck` | **Passed** (`next typegen && tsc --noEmit`) |
| Frontend unit/component tests | `cd frontend-next && npm test` | **27 passed, 0 failed** in 3 files (adapters 14, components 8, contract/registry 5) |
| Frontend production build | `cd frontend-next && npm run build` | **Passed**; 27 static routes generated into `frontend-next/out` |
| Route checks | `cd frontend-next && npm run test:routes` | **2 passed, 0 failed** (24 workspace routes; no Vite-only env access) |
| Numerical parity | `.venv/Scripts/python.exe scripts/verify_phase3_numerical_parity.py` | **11 checks passed, 0 failed** |
| Performance benchmark | `.venv/Scripts/python.exe scripts/benchmark_visualization.py` | **Passed** for 10,000, 100,000, and 500,000 rows |
| Legacy removal | `git rm -r frontend dashboard scripts/build_dashboard.py` | Deleted; no runtime ECharts references remain |

Warnings: NumPy 1.x compiled optional modules (`bottleneck`, `numexpr`) under NumPy 2.5.5 produce non-fatal import warnings. They do not fail tests or the server.

## 2. ECharts Removal Verification

- `frontend-next/package.json` and `package-lock.json`: `echarts` removed (`npm uninstall echarts` removed 3 packages).
- `frontend-next/components/charts/EChartBox.tsx` and `QualityBarChart.tsx`: deleted.
- `frontend/`, `dashboard/`, and `scripts/build_dashboard.py`: deleted with `git rm`.
- Automated test `tests/contract-and-registry.test.ts` scans every runtime TS/TSX/JS/MJS/JSON file under `frontend-next` (excluding `package-lock.json`) for `from 'echarts'`, `require('echarts')`, `EChartBox`, and `echarts-for-react`. It also checks package dependencies and that the legacy folders are gone. **Passed.**
- Historical docs (`docs/architecture-audit.md`, `docs/phase-2-report.md`, `docs/migration-plan.md`) still mention ECharts as history. They are not runtime code.

## 3. Numerical Parity Results

Dataset: `ds_fa990c7233` (`Advanced_Churn_Analysis_Dataset.csv`, 1,000 rows × 27 columns) on the restarted live API at `http://127.0.0.1:8000`. Full output: `reports/benchmarks/phase3-numerical-parity.json` (local, gitignored).

| Check | Result | Evidence |
|---|---|---|
| Dataset profile row/column count | Pass | Canonical matches stored metadata. |
| Pearson correlations | Pass | 120 engine pairs compared with canonical `correlations`; 0 mismatches; maximum absolute coefficient difference **0.0**. Coefficients, raw p-values, FDR-adjusted p-values, significance flags, and observation counts matched exactly. |
| Descriptive statistics | Pass | 162 values compared (mean, median, standard deviation, IQR, minimum, maximum) across profiled numeric columns; 0 mismatches. |
| Missing values summary | Pass | `missing_cells=0`, `missing_percentage=0.0`, `completeness_percentage=100.0`, `complete_rows=1000` identical. |
| Quality dimensions | Pass | Overall score **100.0** in both engine and canonical; 7 dimensions matched. |
| Validation findings | Pass | Schema, constraint, and business-rule affected rows all 0 in both. |
| Decision trust perturbations | Pass | 3 engine tests matched 3 canonical rows exactly. |
| Inspect histogram metadata | Pass | `CustomerID`: 15 bins, 1000 observations, count sum 1000, legacy `distribution` counts match `distribution_bins`, 16 bin edges created. |
| Decision sensitivity artifact | Pass | 4 swing rows; maximum swing 110,110.0. |
| Decision allocation artifact | Pass | 2 segment rows; recommended budgets sum to 100,000.0. |

The categorical inspect check was skipped for this dataset because it has only numeric columns in the profiled sample; the categorical metadata path is covered by adapter tests and the 500k benchmark (`categorical_bins=5`) and the retail dataset probe below.

## 4. Performance Measurements

Synthetic 8-column datasets uploaded through the FastAPI stack with an isolated temporary workspace (`create_app` + `TestClient`). Node timings are wall-clock milliseconds in the local process. Full output: `reports/benchmarks/phase3-performance.json`.

| Rows | CSV size | Upload | Inspect numeric | Inspect categorical | Preview page (100) | Profiling | Quality | Temporal | Canonical missing |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 10,000 | 0.68 MB | 213 ms | 95 ms | 40 ms | 27 ms | 380 ms | 146 ms | 85 ms | 21 ms |
| 100,000 | 6.8 MB | 351 ms | 108 ms | 51 ms | 64 ms | 1,573 ms | 985 ms | 198 ms | 38 ms |
| 500,000 | 34 MB | 1,134 ms | 375 ms | 178 ms | 217 ms | 8,271 ms | 4,639 ms | 766 ms | 71 ms |

Payload caps held at 500,000 rows:

| Output | 500k rows result | Payload size |
|---|---|---:|
| Numeric distribution | 15 bins, 500,000 observations | 3,424 bytes |
| Categorical distribution | 5 categories | 1,647 bytes |
| Preview page | 100 rows returned (100,000 filtered rows; page 250 exists) | 15,610 bytes |
| Temporal series | 180 points returned from 730 periods (`status=completed`) | 14,756 bytes |
| Profiling summary | 8 profiled columns | 21,241 bytes |
| Canonical missing-values table | 33 records | 34,403 bytes |
| Quality CSV export | 9 lines | 3,651 bytes |
| Analytics catalog | 12 entities | 4,021 bytes |

Static asset impact: the static export build contains no ECharts wrapper or ECharts chunk. Exact bundle byte comparison against the Phase 2 build was not recorded before deletion, so no percentage claim is made.

### Large real dataset probe (retail, 525,461 rows)

Live API dataset `ds_484d5eb9ad` (`online_retail_II.xlsx`, 525,461 rows × 8 columns):

| Request | Time | Payload | Result |
|---|---:|---:|---|
| Inspect `Quantity` (numeric) | 315.6 ms | 3,730 bytes | 15 bins, 525,461 observations |
| Inspect `Country` (categorical) | 207.8 ms | 2,612 bytes | 12 categories |
| Preview page 50, size 100, sorted by Quantity | 331.0 ms | 22,160 bytes | 100 rows; 525,461 filtered; 5,255 total pages |
| Temporal | 89.5 ms | 15,488 bytes | 180 returned points of 374 total periods |

## 5. Backend Contract Tests (`tests/test_phase3_analytics_contract.py`)

9 tests passed. They cover catalog and schema endpoints, canonical entity export in JSON and CSV, unavailable artifact state, CSV formula-injection protection, version-specific responses, inspect histogram metadata (bin edges, observation totals, legacy shape preserved), categorical truncation metadata, and 404 handling for unknown entities.

## 6. Frontend Test Coverage

- `tests/adapters.test.ts` (14 tests): null vs zero, NaN/Infinity formatting, outcome vs budget units, CSV formula injection, sampling summary, histogram bin edges and zero counts, categorical metadata, malformed histogram rejection, correlation symmetry/missing pairs/truncation, temporal downsampling preserving endpoints and disclosing sampling, forecast failure rejection and band separation, sensitivity sorting and failure rejection.
- `tests/components.test.tsx` (8 tests): chart/table toggle and pagination, CSV/JSON export triggers, fullscreen open and Escape close, error state with retry, empty state, sampling banner, loading state, accessible horizontal bar labels, null vs zero display, sorting modes, hover tooltip and reference-line text.
- `tests/contract-and-registry.test.ts` (5 tests): canonical table validation (version, source, non-finite rejection, zero acceptance), registry uniqueness and endpoint shape, no ECharts in dependencies or runtime sources, legacy folders absent.
- `tests/routes.test.mjs` (2 tests): 24 routes exist; no Vite-only environment access.
- `tests/setup.ts`: jsdom setup with `ResizeObserver`, `matchMedia`, and Blob URL stubs.

There are no browser end-to-end tests in this phase. Component interactions are tested in jsdom.

## 7. Limitations and Not Verified

- **No visual browser review was run.** Charts were built, typechecked, tested in jsdom, and the backend endpoints were exercised live, but no screenshot or manual click-through of the pages was done. Light and dark theme colors are mapped to CSS variables and not visually inspected.
- **PNG chart export was retired.** CSV/JSON export, fullscreen, and data tables replace it. This follows the prompt's export requirements and is allowed by the parity checklist note ("PNG export works, or its removal is approved and documented").
- **BI connectors were not installed or deployed.** Grafana OSS and Apache Superset readiness is limited to canonical entities, schema/catalog endpoints, CSV/JSON export, and mapping documentation.
- **Performance numbers are single-run local measurements**, not statistically repeated benchmarks. They include in-process TestClient overhead and local disk I/O.
- **OpenAI quota issue from Phase 2 remains unrelated.** The AI Analyst stays on deterministic mode when a key is unavailable.
- **NumPy 2 optional-module warnings** appear on import from prebuilt packages compiled against NumPy 1.x; they are non-fatal.

## 8. Conclusion

Phase 3 is implemented and verified by backend tests, frontend lint/typecheck/tests/build, numerical parity checks, large-dataset benchmarks, and static absence of ECharts runtime code. Phase 4 has not been started.

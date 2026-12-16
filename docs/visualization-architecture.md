# Visualization Architecture

**Date:** 2026-12-16
**Scope:** Phase 3 frontend visualization layer in `frontend-next`.

## 1. Layers

```
Backend FastAPI engines
  -> existing /api/v1 responses + additive /analytics/entities/{entity}
  -> typed adapters (lib/visualizations/adapters.ts)
  -> validated chart data (lib/visualizations/validation.ts)
  -> components (components/visualizations/**)
       core/          ChartContainer, tooltips, legend, empty/error/loading states
       statistical/   HorizontalBarChart, HistogramChart, BoxPlot,
                      CorrelationHeatmap, RelationshipNetworkChart,
                      TemporalSeriesChart, ForecastChart, ScatterPlot, RocCurveChart
       decision/      SensitivityTornado, AllocationComparisonChart
  -> pages (features/**)
```

The backend is the source of truth. Adapters validate, relabel, filter, and reshape engine output. They never compute statistical metrics such as AUC, p-values, quartiles, slopes, confidence intervals, or LP allocations. Derived display values are limited to presentation helpers (positive/negative percentage of a total in a comparison, min/max bucket downsampling for rendering, and pixel/percentage layout).

## 2. Files

| Path | Role |
|---|---|
| `types/visualization.ts` | Canonical contract TS types and chart data types. |
| `lib/visualizations/adapters.ts` | One typed adapter per backend payload. Throws `VisualizationDataError` on malformed shapes. |
| `lib/visualizations/validation.ts` | Runtime validators for chart data and `AnalyticalTable`. Rejects wrong schema versions, malformed sources, non-finite numbers, out-of-range coefficients, negative counts/errors. |
| `lib/visualizations/formatters.ts` | Number, percent, coefficient, p-value, date, currency formatting; null/NaN/Infinity handling; CSV escaping with formula-injection protection. |
| `lib/visualizations/theme.ts` | Semantic color roles mapped to CSS variables; diverging correlation scale; quality/severity roles. |
| `lib/visualizations/export.ts` | Builds CSV/JSON export bundles and triggers browser downloads with sanitized filenames. |
| `lib/visualizations/registry.ts` | Inventory of every visualization: id, chart id, page, library, component, adapter, endpoint. |
| `components/visualizations/core/ChartContainer.tsx` | Shared frame for every chart. |
| `components/visualizations/statistical/*` | Statistical and conventional charts. |
| `components/visualizations/decision/*` | Decision-specific charts. |

## 3. ChartContainer

Every analytical chart is wrapped in `ChartContainer`. It provides:

- Title, description, and loading/error/empty states. Error state exposes a Retry button when a callback is supplied.
- Sampling disclosure banner when an adapter marks data as sampled.
- **Data table** toggle with 25-row pagination. Nulls render as "Not available", zero renders as `0`, booleans render as Yes/No.
- **CSV** and **JSON** downloads from the same validated table/bundle shown in the chart.
- **Fullscreen** dialog. Escape closes it; body scroll is locked while open. The chart child receives `height: 520` in fullscreen.
- "What is measured", "How to read it", "Why it matters", and "Threshold / attention" notes where supplied.
- Optional header actions (for example the bar sort selector).

## 4. Chart Components and Interactions

| Component | Library | Interactions |
|---|---|---|
| `HorizontalBarChart` | HTML/CSS | Hover/focus tooltip, accessible `listitem` labels, optional sort selector (as provided, largest first, smallest first, label A–Z), signed bars around zero, error whiskers, dashed reference/threshold line. |
| `HistogramChart` | Recharts (numeric); delegates to `HorizontalBarChart` for categorical | Bin/category tooltip with counts and percentage of non-null values, rotated labels, bin metadata footer, truncation note. |
| `BoxPlot` | Native SVG | Accessible image label, min/P25/median/P75/max/mean markers, outlier detector badges, data table and CSV/JSON. |
| `CorrelationHeatmap` | HTML/CSS grid | Hover/focus/click cell detail, coefficient and adjusted p-value, significance marker, diverging teal/blue scale, scroll region, "Not available" hatching, click opens the workspace context drawer with evidence text. |
| `RelationshipNetworkChart` | Native SVG | Deterministic force layout, node/edge hover and focus details, pointer drag to pan, wheel zoom, zoom in/out/reset buttons, edge list in data table. |
| `TemporalSeriesChart` | Recharts | Observed and rolling-mean tooltip, change-point reference line, brush zoom for series over 20 points, sampling disclosure. |
| `ForecastChart` | Recharts | History, forecast, 80% and 95% bands, tooltip with interval bounds, model/backtest summary in data table/JSON. |
| `ScatterPlot` | Recharts | Group legend, optional identity line, tooltip with group label and coordinates, distinct color and marker shape per cluster (up to four shapes cycling). |
| `RocCurveChart` | Recharts | Model and random-baseline lines, AUC and optimal threshold in interpretation notes, curve point table. |
| `SensitivityTornado` | HTML/CSS | Lever range bars, proposed-outcome vertical marker, hover/focus tooltip with low/high/swing/baseline/proposed values, swing-ranked order from the backend adapter. |
| `AllocationComparisonChart` | Recharts | Grouped optimized vs equal-baseline bars, segment tooltip, budget/lift summary, disclaimer. |

## 5. State, Stale Data, and Failure Handling

- Pages store action results (ML training, unsupervised run, forecast, decision simulation, optimization) in local state and reset them when `activeDatasetId` changes.
- Query keys include the active dataset and version where applicable.
- Chart dataset keys (`chartId_datasetId`) include the dataset, version or selected column, and scenario inputs where relevant so a viewer never mistakes a chart for another dataset's result.
- Every adapter call from a page is wrapped so malformed or failed responses show an error state or `HonestStateCard` instead of crashing. No `dangerouslySetInnerHTML` is used.
- React Query failures render an inline error with a Retry action.

## 6. Lazy Loading and Performance

- Heavy chart components (heatmap, network, temporal, histogram, box plot, scatter, ROC, forecast, sensitivity, allocation) are loaded with `next/dynamic` (`ssr: false`) and a skeleton fallback.
- Backend aggregation limits browser work: at most 15 histogram bins, top 12 categories plus `other_count`, latest 180 temporal periods from the backend, residual scatter capped at 100 held-out rows, PCA projection capped at 300 rows, network capped at 120 edges in the view (50 in the retired ECharts view).
- Temporal view applies min/max bucket downsampling to at most 360 points and discloses the sample.
- Chart data tables are paginated in the browser; Explorer uses server-side pagination, sorting, and filtering.
- Memoization is used for adapter outputs, chart data, tables, export bundles, network layout, and bar sorting where inputs are stable.

## 7. Theme and Accessibility

- CSS custom properties live in `frontend-next/app/globals.css` for light (`:root`) and dark (`.dark`): `--viz-primary`, `--viz-secondary`, `--viz-warning`, `--viz-error`, `--viz-tertiary`, `--viz-muted`, `--viz-grid`, `--viz-axis`, `--viz-surface`, `--viz-track`, `--viz-positive`, `--viz-negative`, `--viz-neutral`, `--viz-threshold`.
- Meaning is never carried by color alone: bars have text values and accessible labels, correlation cells show numeric r and `*` for significance, scatter clusters also differ by marker shape, and network nodes differ by shape (circle for numeric, rounded square for categorical).
- Interactive rows and cells are focusable with keyboard focus styles; live detail regions use `aria-live="polite"`.
- Charts respect container width. The heatmap scrolls horizontally rather than squeezing cells.

## 8. Registry

`VISUALIZATION_REGISTRY` lists 21 entries with unique chart IDs, component names, adapter names, backend endpoints, and library choice. The test suite checks the registry and scans runtime files to confirm ECharts is absent.

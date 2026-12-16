# Analytical Data Contracts

**Date:** 2026-12-16
**Schema version:** `decisioniq.analytical.v1`
**Backend package:** `src/decisioniq/analytics/`

## 1. Purpose

The analytical contract is a provider-independent, versioned representation of DecisionIQ results. It feeds chart adapters, CSV/JSON exports, and future BI integrations without tying data shape to Recharts or any other chart library.

The contract is **additive**. Existing `/api/v1` endpoints keep their previous fields. Only the column inspect response gained extra metadata fields; its old `distribution` shape is unchanged.

## 2. Models (`schemas.py`)

All models use Pydantic with `extra="forbid"`.

### `AnalyticalRecord`

One metric observation, flattened for tabular use.

| Field | Type | Notes |
|---|---|---|
| `schema_version` | string | Always `decisioniq.analytical.v1`. |
| `dataset_id` | string | Required. |
| `analysis_id` | string | Groups rows from one analysis run. |
| `experiment_id` | string or null | Used for decision artifacts and ML experiments. |
| `metric_id` | string | Metric name, for example `pearson_r`, `missing_cells`. |
| `metric_value` | string / int / float / bool / null | Null stays null; zero stays zero. Non-finite floats become null in builders. |
| `metric_unit` | string or null | For example `percent`, `rows`, `correlation_coefficient`, `outcome_value`, `budget_units`. |
| `dimension_values` | map of scalars | Flattened to `dim_<name>` columns in CSV export. |
| `timestamp` | string or null | ISO timestamp for temporal rows. |
| `statistical_method` | string or null | Engine method label. |
| `sample_size` | integer or null | Observations used by the engine. |
| `baseline_value`, `observed_value`, `threshold` | number or null | Comparison and threshold context. |
| `p_value`, `adjusted_p_value` | number or null | Preserved from engine output; adjusted values are FDR-adjusted where the engine provides them. |
| `statistically_significant` | boolean or null | Preserved distinction between false and not tested. |
| `status` | string or null | Engine status such as `stable`, `sensitive`, `passed`. |
| `data_freshness` | string or null | Artifact timestamp or profiling timestamp. |
| `aggregation_method` | string or null | Engine aggregation label. |
| `sampling` | `SamplingMetadata` | Always present. |
| `source` | `SourceInfo` | Always present. |
| `notes` | string or null | Evidence and disclaimers. |

### `SamplingMetadata`

`schema_version` is not duplicated here. Fields: `sampled` (bool), `method`, `sample_size`, `population_size`, `seed`, `note`.

### `SourceInfo`

`system` (default `decisioniq`), `endpoint` (required), `artifact_kind`, `artifact_id`, `engine`.

### `AnalyticalTable`

Top-level response for an entity. Fields: `schema_version`, `entity`, `title`, `description`, `dataset_id`, `dataset_name`, `version_id`, `analysis_id`, `generated_at`, `data_freshness`, `available` (bool), `reason` (when unavailable), `columns`, `records`, `sampling`, `source`, `metadata`.

### `EntityDefinition` / `AnalyticalCatalog`

Catalog of entities with `id`, `title`, `description`, `granularity`, `suitable_for`, `requires_artifact`, `notes`.

## 3. Entities

Twelve canonical entities are defined in `builders.py`:

| Entity | Requires artifact | Granularity | Key metrics / notes |
|---|---|---|---|
| `dataset_profile` | — | One row per dataset version | row/column counts, missing cells, duplicates, candidate keys, constant columns, overall quality score. |
| `column_statistics` | — | Column × metric | missing count/%, unique count, uniqueness ratio, descriptive statistics, skewness/kurtosis, outlier counts and consensus counts by detector. |
| `missing_values` | — | Summary rows + column × metric | completeness, complete rows, per-column missing count/percentage/severity and recommended action in notes. |
| `quality_dimensions` | — | Overall + dimension | Seven quality dimension scores, measurement type, status, evidence. |
| `validation_findings` | — | Layer × metric + rule/event rows | Schema, constraint, and contextual business-rule counts; rule issues and exceptions; contextual business events. |
| `correlations` | — | Pair × metric | Pearson/Spearman/Kendall coefficients with raw and FDR-adjusted p-values; Cramér's V; numeric-categorical effect sizes. |
| `anomaly_summary` | — | Detector comparison metrics + flagged rows | Detector counts and up to 500 anomaly rows without raw feature values; sampling disclosed when the engine sampled. |
| `temporal_analysis` | — | Trend/change-point metrics + timestamp × metric | Trend slope, R², p-value, change-point means, cusum peak, observed and rolling-mean values for the returned periods; sampling disclosed when the backend truncated to the latest 180 periods. |
| `decision_sensitivity` | `decision` | Metrics + lever rows | Latest simulation outcomes, Monte Carlo intervals, probability of beating baseline, leverage swings with low/high outcomes. |
| `decision_allocation` | `optimization` | Metrics + segment rows | Estimated lift, baseline/optimized scores, recommended budget vs equal baseline, share, observed mean, observation count, constraints. |
| `decision_trust` | `trust` or computed on request | Stability score, gate rows, perturbation rows | Gates carry observed/threshold text; perturbations carry shift percentage and the 5% stability threshold. Does not invent decision-flip thresholds or blast radius. |
| `ml_experiments` | `ml` | Experiment × model × metric | Saved experiment leaderboard scores, test metrics, model card linkage where available. |

When an artifact is missing for a required entity, the endpoint returns a valid table with `available: false`, a `reason`, zero records, and source metadata. It never fabricates results.

## 4. Endpoints

All routes are additive under `/api/v1/datasets/{dataset_id}`:

| Method | Path | Response |
|---|---|---|
| GET | `/analytics/catalog` | `AnalyticalCatalog` JSON with all 12 entity definitions. |
| GET | `/analytics/schema` | Schema version and JSON Schema for `AnalyticalRecord` and `AnalyticalTable`. |
| GET | `/analytics/entities/{entity}?format=json` | `AnalyticalTable` JSON. Optional `version_id`. |
| GET | `/analytics/entities/{entity}?format=csv` | Flattened CSV attachment. |

Invalid entity names return 404. Invalid formats are rejected by query validation (only `json` and `csv`).

### Inspect metadata extension

`GET /api/v1/datasets/{dataset_id}/columns/{column_name}/inspect` keeps the old `distribution` list of `{bin, count}` objects and adds:

- `distribution_bins`: list of `{index, label, lower, upper, count, percentage}`.
- `distribution_metadata`: `kind` (`histogram` or `categorical`), `method`, `bins`, `bin_edges`, `observations`, `total_rows`, `missing_rows`, `missing_pct`, `sampled`, `note`, and for categorical columns `truncated`, `categories_total`, `categories_shown`, `other_count`.

Numeric histograms use backend equal-width bins (at most 15). Categorical distributions show the top 12 categories and group the remainder in `other_count`.

## 5. Export Format (`exporters.py`)

- **JSON** is the Pydantic `AnalyticalTable` serialized with `mode="json"`. Nulls remain `null`.
- **CSV** flattens each record into stable columns: all record fields plus `dim_<dimension>` columns. `dimension_values`, `sampling`, and `source` are JSON-encoded strings. Scalar values are written directly.
- **Formula-injection protection:** any text cell that begins with `=`, `+`, `-`, `@`, tab, or carriage return is prefixed with a single quote `'`. Values are RFC 4180 quoted when they contain commas, quotes, or newlines.
- Filenames are `decisioniq_<dataset_id>_<entity>.csv` and set in `Content-Disposition`.

Frontend chart exports use the same principles in `lib/visualizations/formatters.ts` (`csvCell`, `buildCsv`) and include a `schema_version: "decisioniq.visualization.v1"` wrapper for JSON.

## 6. Frontend Validation

`frontend-next/lib/visualizations/validation.ts` exposes `validateAnalyticalTable` and `validateAnalyticalRecord`. It checks:

- `schema_version` equals `decisioniq.analytical.v1`.
- Required string ids, boolean `available`, and object `source` with an `endpoint`.
- Record ids, schema version, `dimension_values` object, and `source.endpoint`.
- Rejects non-finite numbers in `metric_value`, `sample_size`, `baseline_value`, `observed_value`, `threshold`, `p_value`, and `adjusted_p_value`. Malformed numeric types are rejected. Null is accepted as missing, zero is accepted as zero.

Tests in `frontend-next/tests/contract-and-registry.test.ts` cover valid tables, zero values, invalid schema versions, malformed sources, and non-finite p-values.

## 7. Compatibility Rules

1. Do not rename or remove existing `/api/v1` fields.
2. Add new fields without changing existing meaning.
3. Bump `schema_version` for breaking changes to canonical models.
4. Keep null distinct from zero and keep statistical significance tri-state (true, false, null).
5. Record sampling metadata whenever a consumer does not see the full population.
6. Do not publish raw uploaded rows through canonical analytics entities. Anomaly rows and experiment rows exclude raw feature values.

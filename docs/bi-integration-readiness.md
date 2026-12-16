# BI Integration Readiness — Grafana OSS and Apache Superset

**Date:** 2026-12-16
**Scope:** Phase 3 preparation only. No BI connector is deployed, and no BI service is required at runtime.

## 1. Ground Rules

- Targets are **Grafana OSS** (AGPL-3.0) and **Apache Superset** (Apache-2.0) only.
- No Grafana Cloud, Grafana Enterprise, Power BI, commercial Superset hosting, or paid connectors.
- No raw uploaded datasets are automatically published. Canonical entities expose metrics, dimensions, and evidence fields only; raw feature rows are excluded from anomaly and ML exports.
- Credentials and connection strings are not stored in this repository. Phase 3 uses local trusted mode with no authentication.

## 2. What Is Ready

1. **Canonical catalog and schema endpoints** let a connector discover entities and columns:
   - `GET /api/v1/datasets/{id}/analytics/catalog`
   - `GET /api/v1/datasets/{id}/analytics/schema`
2. **Stable entity endpoints** return JSON or flattened CSV:
   - `GET /api/v1/datasets/{id}/analytics/entities/{entity}`
3. **Stable record shape** with `schema_version`, `dataset_id`, `analysis_id`, `metric_id`, `metric_value`, `metric_unit`, `dimension_values`, `p_value`/`adjusted_p_value`, `statistically_significant`, `status`, `sampling`, `source`, and `notes`.
4. **12 canonical entities** covering profile, statistics, missingness, quality, validation, correlations, anomalies, temporal analysis, decision sensitivity, allocation, trust, and ML experiments.
5. **Sampling disclosure** so panels can warn when a series or scatter uses a sample.
6. **CSV export** with flattened dimension columns and formula-injection protection for spreadsheet consumers.
7. **Catalog metadata** (`granularity`, `suitable_for`, `requires_artifact`, `notes`) to guide panel mapping.

## 3. Entity Mapping Guide

### Grafana OSS

Use a Grafana data source that can read JSON or a SQL table (for example the Infinity plugin or a database source fed by an export pipeline). Phase 3 does not install either.

| Panel need | Entity | Suggested display | Notes |
|---|---|---|---|
| Dataset inventory / scorecard | `dataset_profile` | Stat panels | `row_count`, `column_count`, `overall_measured_quality_score`. |
| Missingness alerting | `missing_values` | Bar gauge / table | Filter `metric_id = column_missing_percentage`; map `dim_severity`. |
| Quality scorecard | `quality_dimensions` | Gauge / bar gauge | Use `quality_dimension_score` and `dim_dimension`; mark `dim_measurement_type = inferred_proxy` differently. |
| Validation exceptions | `validation_findings` | Table / alert list | `business_rule_affected_rows` and `dim_rule_id`. |
| Temporal operations | `temporal_analysis` | Time-series panel | Filter `metric_id = observed_value` and `rolling_mean`; use `timestamp`. |
| Decision stability | `decision_trust` | Stat + table | Stability score and perturbation shifts; threshold 5%. |
| Decision scenario | `decision_sensitivity` | Bar gauge / table | `sensitivity_swing` by `dim_lever`; requires a decision artifact. |

Grafana time-series mapping: set `timestamp` as the time field, `metric_value` as the value, and split series by `metric_id` or `dim_<name>`.

### Apache Superset

Load canonical JSON/CSV into a SQL table (for example the local SQLite metadata store or a Parquet ingest job) and register it as a dataset. Phase 3 does not create Superset datasets automatically.

| Superset need | Entity | Suggested chart | Notes |
|---|---|---|---|
| Overview KPI cards | `dataset_profile`, `quality_dimensions` | Big number / heatmap | Quality grade in `dim_quality_grade`. |
| Column quality table | `column_statistics` | Table with conditional formatting | Pivot on `dim_column` and `metric_id`. |
| Missing values | `missing_values` | Bar chart | `column_missing_percentage` by `dim_column`, colored by `dim_severity`. |
| Correlation explorer | `correlations` | Table / heatmap | Filter `dim_method = pearson`; include adjusted p-values and significance. |
| Anomaly triage | `anomaly_summary` | Table | `anomaly_score` by `dim_row_index`; raw feature values are not present. |
| Model comparison | `ml_experiments` | Grouped bar / table | Selection and test metrics by `dim_model_name` and `dim_experiment_id`. |
| Budget allocation | `decision_allocation` | Grouped bar | `recommended_budget` vs `baseline_value` by `dim_segment`. |

Recommended Superset column roles: dimensions = `dataset_id`, `analysis_id`, `metric_id`, `dim_*`, `timestamp`, `status`; metrics = `metric_value`, `sample_size`, `baseline_value`, `observed_value`, `threshold`, `p_value`, `adjusted_p_value`.

## 4. Deliberately Absent Mapping Items

The following were requested in the Phase 3 prompt as possible BI needs, but no corresponding engine exists. They are **not fabricated**:

| Item | Status | What is provided instead |
|---|---|---|
| Decision-flip threshold | Not present as a standalone engine field. | `decision_trust` exposes trust gates with observed/threshold text and perturbation shift percentages. Decision simulations expose `prob_beat_baseline_pct` and Monte Carlo percentiles. |
| Blast-radius engine | Not present. | No blast-radius entity is emitted. |
| Standalone safeguard engine | Not present as a separate engine. | `decision_trust` exports the existing trust gates and perturbation stability tests (`metric_shift_pct`, `stable`, 5% threshold). |
| Raw uploaded dataset publication | Not allowed by design. | Canonical tables emit derived metrics, dimensions, and evidence only. |
| Scheduled refresh / live connector | Not implemented in Phase 3. | Fetch endpoints on demand; callers can poll or export CSV/JSON. |

If a later phase adds these engines, add new entities and bump documentation without changing existing entity meanings.

## 5. Suggested Integration Steps (Not Executed)

1. Start DecisionIQ locally (`uvicorn decisioniq.api.main:app --host 127.0.0.1 --port 8000`).
2. Fetch `/api/v1/datasets/{id}/analytics/catalog` and confirm the entity list.
3. Pull `/api/v1/datasets/{id}/analytics/entities/{entity}` as JSON or CSV.
4. Persist the flattened tables into a BI-readable store (SQLite table, Parquet, or CSV upload) using `schema_version` and `entity` as table identifiers.
5. Build panels from the mapping guide above and keep the sampling disclosure visible where `sampling.sampled = true`.
6. Keep BI connection details in the BI tool or local environment only, never in the repository.

## 6. Security and Reliability Notes

- Do not expose the FastAPI port to an untrusted network without adding authentication in a later phase.
- Canonical exports inherit the backend's formula-injection protection for CSV cells starting with `=`, `+`, `-`, `@`, tab, or carriage return.
- Null values in p-values and metrics mean "not available"; they do not mean zero.
- Unavailable artifacts return `available: false` with a reason so BI jobs can skip the table instead of charting empty data as zero.

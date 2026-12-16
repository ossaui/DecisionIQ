"""Build canonical analytical tables from existing engine outputs.

No statistical value is recomputed here. Builders only select, label, and
flatten values that the Python engines already produced.
"""

from __future__ import annotations

import json
import math
from typing import Any

from .schemas import (
    ANALYTICAL_SCHEMA_VERSION,
    AnalyticalColumn,
    AnalyticalRecord,
    AnalyticalTable,
    EntityDefinition,
    SamplingMetadata,
    SourceInfo,
    utc_now_iso,
)

METRIC_COLUMNS: list[AnalyticalColumn] = [
    AnalyticalColumn(name="schema_version", dtype="string", role="metadata"),
    AnalyticalColumn(name="dataset_id", dtype="string", role="dimension"),
    AnalyticalColumn(name="analysis_id", dtype="string", role="metadata"),
    AnalyticalColumn(name="experiment_id", dtype="string", role="metadata"),
    AnalyticalColumn(name="metric_id", dtype="string", role="dimension"),
    AnalyticalColumn(name="metric_value", dtype="number", role="metric", description="Value may also be text or boolean for qualitative results."),
    AnalyticalColumn(name="metric_unit", dtype="string", role="metadata"),
    AnalyticalColumn(name="dimension_values", dtype="json", role="dimension", description="Flattened to dim_<name> columns in CSV."),
    AnalyticalColumn(name="timestamp", dtype="datetime", role="dimension"),
    AnalyticalColumn(name="statistical_method", dtype="string", role="metadata"),
    AnalyticalColumn(name="sample_size", dtype="integer", role="metadata"),
    AnalyticalColumn(name="baseline_value", dtype="number", role="metric"),
    AnalyticalColumn(name="observed_value", dtype="number", role="metric"),
    AnalyticalColumn(name="threshold", dtype="number", role="metric"),
    AnalyticalColumn(name="p_value", dtype="number", role="metric"),
    AnalyticalColumn(name="adjusted_p_value", dtype="number", role="metric"),
    AnalyticalColumn(name="statistically_significant", dtype="boolean", role="metric"),
    AnalyticalColumn(name="status", dtype="string", role="dimension"),
    AnalyticalColumn(name="data_freshness", dtype="datetime", role="metadata"),
    AnalyticalColumn(name="aggregation_method", dtype="string", role="metadata"),
    AnalyticalColumn(name="sampling", dtype="json", role="metadata"),
    AnalyticalColumn(name="source", dtype="json", role="metadata"),
    AnalyticalColumn(name="notes", dtype="string", role="metadata"),
]

ENTITY_DEFINITIONS: list[EntityDefinition] = [
    EntityDefinition(
        id="dataset_profile",
        title="Dataset profile",
        description="Dataset metadata, structural summary, and the latest measured quality score.",
        granularity="one row per dataset version",
        suitable_for=["Superset overview cards", "Grafana dataset inventory"],
    ),
    EntityDefinition(
        id="column_statistics",
        title="Column statistics",
        description="Descriptive statistics and outlier detector counts per column.",
        granularity="one row per column and metric",
        suitable_for=["Superset column tables", "data quality monitoring"],
    ),
    EntityDefinition(
        id="missing_values",
        title="Missing-value summary",
        description="Completeness metrics and per-column missingness with severity.",
        granularity="one summary row per dataset plus one row per column and metric",
        suitable_for=["completeness dashboards", "alerting"],
    ),
    EntityDefinition(
        id="quality_dimensions",
        title="Data quality dimensions",
        description="Scores for the seven quality dimensions and the overall measured score.",
        granularity="one row per dimension or overall metric",
        suitable_for=["scorecards", "quality trend charts"],
    ),
    EntityDefinition(
        id="validation_findings",
        title="Validation findings",
        description="Schema, constraint, and contextual business-rule findings.",
        granularity="one row per validation metric or business-rule issue",
        suitable_for=["exception triage", "ranked violation charts"],
    ),
    EntityDefinition(
        id="correlations",
        title="Correlation and association results",
        description="Pearson/Spearman/Kendall coefficients, Cramér's V, and numeric-categorical effect sizes with FDR-adjusted p-values.",
        granularity="one row per tested pair and metric",
        suitable_for=["correlation tables", "feature relationship analysis"],
    ),
    EntityDefinition(
        id="anomaly_summary",
        title="Anomaly summary",
        description="Detector comparison counts and flagged anomaly records without raw feature values.",
        granularity="one row per detector metric or flagged anomaly",
        suitable_for=["anomaly monitoring", "triage lists"],
    ),
    EntityDefinition(
        id="temporal_analysis",
        title="Temporal analysis",
        description="Trend, change point, seasonality, and the latest observed/rolling series values.",
        granularity="one summary metric or one timestamp/metric row",
        suitable_for=["time-series panels", "operations dashboards"],
    ),
    EntityDefinition(
        id="decision_sensitivity",
        title="Decision sensitivity",
        description="Latest what-if and Monte Carlo outcome plus tornado lever swings.",
        granularity="one metric or lever row per simulation",
        requires_artifact="decision",
        suitable_for=["scenario dashboards", "sensitivity rankings"],
    ),
    EntityDefinition(
        id="decision_allocation",
        title="Decision allocation",
        description="Latest constrained LP allocation with optimized and equal-baseline budgets.",
        granularity="one segment or summary metric row per optimization",
        requires_artifact="optimization",
        suitable_for=["budget allocation charts", "segment comparisons"],
    ),
    EntityDefinition(
        id="decision_trust",
        title="Decision trust and safeguards",
        description="Trust gate results, recommendation stability, and perturbation safeguard tests.",
        granularity="one gate, perturbation, or summary metric row",
        requires_artifact="trust",
        suitable_for=["safeguard status panels", "trust monitoring"],
        notes="No separate decision-flip threshold or blast-radius engine exists. This entity exposes the trust gates and perturbation tests that do exist.",
    ),
    EntityDefinition(
        id="ml_experiments",
        title="ML experiment history",
        description="Saved ML benchmark runs, model leaderboard scores, and held-out test metrics.",
        granularity="one row per experiment, model, and metric",
        requires_artifact="ml",
        suitable_for=["experiment history charts", "model comparison tables"],
    ),
]


def _num(value: Any) -> float | int | None:
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, (int,)):
        return int(value)
    if isinstance(value, float):
        return value if math.isfinite(value) else None
    try:
        parsed = float(value)
    except (TypeError, ValueError):
        return None
    return parsed if math.isfinite(parsed) else None


def _scalar(value: Any) -> Any:
    if value is None or isinstance(value, (str, bool, int)):
        return value
    if isinstance(value, float):
        return value if math.isfinite(value) else None
    if isinstance(value, (list, dict)):
        return json.dumps(value, ensure_ascii=False, sort_keys=True)
    return str(value)


def _dims(**values: Any) -> dict[str, Any]:
    return {key: _scalar(value) for key, value in values.items() if value is not None}


class _Builder:
    def __init__(
        self,
        *,
        entity: str,
        dataset_id: str,
        analysis_id: str,
        endpoint: str,
        dataset_name: str | None = None,
        version_id: str | None = None,
        data_freshness: str | None = None,
        artifact_kind: str | None = None,
        artifact_id: str | None = None,
        engine: str | None = None,
    ) -> None:
        self.entity = entity
        self.dataset_id = dataset_id
        self.analysis_id = analysis_id
        self.dataset_name = dataset_name
        self.version_id = version_id
        self.data_freshness = data_freshness
        self.source = SourceInfo(
            endpoint=endpoint,
            artifact_kind=artifact_kind,
            artifact_id=artifact_id,
            engine=engine,
        )
        self.records: list[AnalyticalRecord] = []
        self.sampling = SamplingMetadata()
        self.metadata: dict[str, Any] = {}

    def add(
        self,
        metric_id: str,
        metric_value: Any,
        *,
        metric_unit: str | None = None,
        dimensions: dict[str, Any] | None = None,
        experiment_id: str | None = None,
        timestamp: str | None = None,
        statistical_method: str | None = None,
        sample_size: int | None = None,
        baseline_value: Any = None,
        observed_value: Any = None,
        threshold: Any = None,
        p_value: Any = None,
        adjusted_p_value: Any = None,
        statistically_significant: bool | None = None,
        status: str | None = None,
        aggregation_method: str | None = None,
        notes: str | None = None,
    ) -> None:
        self.records.append(
            AnalyticalRecord(
                schema_version=ANALYTICAL_SCHEMA_VERSION,
                dataset_id=self.dataset_id,
                analysis_id=self.analysis_id,
                experiment_id=experiment_id,
                metric_id=metric_id,
                metric_value=metric_value if isinstance(metric_value, (str, bool, int)) else _num(metric_value),
                metric_unit=metric_unit,
                dimension_values=_dims(**(dimensions or {})),
                timestamp=timestamp,
                statistical_method=statistical_method,
                sample_size=sample_size,
                baseline_value=_num(baseline_value),
                observed_value=_num(observed_value),
                threshold=_num(threshold),
                p_value=_num(p_value),
                adjusted_p_value=_num(adjusted_p_value),
                statistically_significant=statistically_significant,
                status=status,
                data_freshness=self.data_freshness,
                aggregation_method=aggregation_method,
                sampling=self.sampling,
                source=self.source,
                notes=notes,
            )
        )

    def table(
        self,
        title: str,
        description: str,
        *,
        available: bool = True,
        reason: str | None = None,
    ) -> AnalyticalTable:
        return AnalyticalTable(
            schema_version=ANALYTICAL_SCHEMA_VERSION,
            entity=self.entity,
            title=title,
            description=description,
            dataset_id=self.dataset_id,
            dataset_name=self.dataset_name,
            version_id=self.version_id,
            analysis_id=self.analysis_id,
            generated_at=utc_now_iso(),
            data_freshness=self.data_freshness,
            available=available,
            reason=reason,
            columns=METRIC_COLUMNS,
            records=self.records,
            sampling=self.sampling,
            source=self.source,
            metadata=self.metadata,
        )


def _entity_def(entity: str) -> EntityDefinition:
    for definition in ENTITY_DEFINITIONS:
        if definition.id == entity:
            return definition
    raise KeyError(entity)


def _structural_columns(profiling: dict[str, Any]) -> list[dict[str, Any]]:
    columns = ((profiling.get("modules") or {}).get("structural") or {}).get("result", {}).get("columns") or []
    return columns if isinstance(columns, list) else []


def build_dataset_profile(
    *,
    dataset: dict[str, Any],
    profiling: dict[str, Any],
    quality: dict[str, Any] | None,
    endpoint: str,
    analysis_id: str,
    version_id: str | None,
) -> AnalyticalTable:
    definition = _entity_def("dataset_profile")
    builder = _Builder(
        entity=definition.id,
        dataset_id=str(dataset["id"]),
        dataset_name=dataset.get("name"),
        analysis_id=analysis_id,
        endpoint=endpoint,
        version_id=version_id,
        data_freshness=profiling.get("generated_at"),
        engine="UniversalProfiler",
    )
    summary = ((profiling.get("modules") or {}).get("structural") or {}).get("result", {}).get("dataset_summary") or {}
    structural = ((profiling.get("modules") or {}).get("structural") or {}).get("result") or {}
    builder.add("row_count", _num(dataset.get("row_count")) or _num(summary.get("row_count")), metric_unit="rows", aggregation_method="stored metadata")
    builder.add("column_count", _num(dataset.get("column_count")) or _num(summary.get("column_count")), metric_unit="columns", aggregation_method="stored metadata")
    builder.add("missing_cells", summary.get("missing_cells"), metric_unit="cells", aggregation_method="full dataset scan")
    builder.add("missing_percentage", summary.get("missing_percentage"), metric_unit="percent", aggregation_method="full dataset scan")
    builder.add("duplicate_rows", summary.get("duplicate_rows"), metric_unit="rows", aggregation_method="full dataset scan")
    builder.add("candidate_keys", len(structural.get("candidate_keys") or []), metric_unit="columns", aggregation_method="structural profile")
    builder.add("constant_columns", len(structural.get("constant_columns") or []), metric_unit="columns", aggregation_method="structural profile")
    if isinstance(quality, dict):
        builder.add(
            "overall_measured_quality_score",
            quality.get("overall_measured_quality_score"),
            metric_unit="percent",
            statistical_method="7-dimension quality scorer",
            dimensions={"quality_grade": quality.get("quality_grade"), "measured_dimensions_count": quality.get("measured_dimensions_count")},
        )
    builder.metadata = {
        "industry": dataset.get("industry"),
        "is_demo": dataset.get("is_demo"),
        "schema_fingerprint": dataset.get("schema_fingerprint"),
        "column_count": dataset.get("column_count"),
        "schema_version": ANALYTICAL_SCHEMA_VERSION,
    }
    return builder.table(definition.title, definition.description)


def build_column_statistics(
    *,
    dataset: dict[str, Any],
    profiling: dict[str, Any],
    endpoint: str,
    analysis_id: str,
    version_id: str | None,
) -> AnalyticalTable:
    definition = _entity_def("column_statistics")
    builder = _Builder(
        entity=definition.id,
        dataset_id=str(dataset["id"]),
        dataset_name=dataset.get("name"),
        analysis_id=analysis_id,
        endpoint=endpoint,
        version_id=version_id,
        data_freshness=profiling.get("generated_at"),
        engine="UniversalProfiler",
    )
    structural = _structural_columns(profiling)
    modules = profiling.get("modules") or {}
    stat_cols = ((modules.get("statistical") or {}).get("result") or {}).get("columns") or []
    outlier_cols = ((modules.get("outliers") or {}).get("result") or {}).get("columns") or []
    stat_by_col = {str(c.get("column_name")): c for c in stat_cols if isinstance(c, dict)}
    outlier_by_col = {str(c.get("column_name")): c for c in outlier_cols if isinstance(c, dict)}
    row_count = _num(dataset.get("row_count")) or int(row_count_value(profiling))

    for col in structural:
        name = str(col.get("column_name"))
        dims = {"column": name, "detected_type": col.get("detected_type"), "physical_dtype": col.get("physical_dtype")}
        non_null = col.get("non_null_count")
        sample_size = int(non_null) if isinstance(non_null, (int, float)) and math.isfinite(float(non_null)) else None
        builder.add("missing_count", col.get("missing_count"), metric_unit="rows", dimensions=dims, statistical_method="structural_profile", sample_size=sample_size)
        builder.add("missing_percentage", col.get("missing_percentage"), metric_unit="percent", dimensions=dims, statistical_method="structural_profile", sample_size=sample_size)
        builder.add("unique_count", col.get("unique_count"), metric_unit="values", dimensions=dims, statistical_method="structural_profile", sample_size=sample_size)
        builder.add("uniqueness_ratio", col.get("uniqueness_ratio"), metric_unit="ratio", dimensions=dims, statistical_method="structural_profile", sample_size=sample_size)

        stat = stat_by_col.get(name)
        if stat and stat.get("status") == "profiled":
            sdims = {**dims, "status": stat.get("status")}
            sample = _num(stat.get("valid_count"))
            method = "descriptive_statistics"
            for metric in ("mean", "median"):
                builder.add(metric, (stat.get("central_tendency") or {}).get(metric), dimensions=sdims, statistical_method=method, sample_size=int(sample) if sample is not None else None)
            dispersion = stat.get("dispersion") or {}
            for metric, key in (("standard_deviation", "standard_deviation"), ("variance", "variance"), ("range", "range"), ("iqr", "iqr"), ("median_absolute_deviation", "median_absolute_deviation")):
                builder.add(metric, dispersion.get(key), dimensions=sdims, statistical_method=method, sample_size=int(sample) if sample is not None else None)
            position = stat.get("position") or {}
            for metric in ("minimum", "maximum", "q1", "q2", "q3"):
                builder.add(metric, position.get(metric), dimensions=sdims, statistical_method=method, sample_size=int(sample) if sample is not None else None)
            distribution = stat.get("distribution") or {}
            builder.add("skewness", distribution.get("skewness"), dimensions=sdims, statistical_method=method, sample_size=int(sample) if sample is not None else None)
            builder.add("excess_kurtosis", distribution.get("excess_kurtosis"), dimensions=sdims, statistical_method=method, sample_size=int(sample) if sample is not None else None)

        outlier = outlier_by_col.get(name)
        if outlier and outlier.get("status") == "profiled":
            methods = outlier.get("methods") or {}
            finite = _num(outlier.get("finite_count"))
            agreement = outlier.get("agreement") or {}
            sample = int(finite) if finite is not None else None
            for detector, metric_key, threshold_key in (
                ("iqr", "iqr", "upper_bound"),
                ("zscore", "zscore", "threshold"),
                ("modified_zscore", "modified_zscore", "threshold"),
            ):
                detail = methods.get(metric_key) or {}
                if detail.get("status") == "evaluated":
                    dims = {**dims, "detector": detector}
                    builder.add(
                        f"outlier_count_{detector}",
                        detail.get("outlier_count"),
                        metric_unit="rows",
                        dimensions=dims,
                        statistical_method=f"outlier_{detector}",
                        sample_size=sample,
                        threshold=detail.get(threshold_key),
                    )
                    builder.add(
                        f"outlier_percentage_{detector}",
                        detail.get("outlier_percentage"),
                        metric_unit="percent",
                        dimensions=dims,
                        statistical_method=f"outlier_{detector}",
                        sample_size=sample,
                        threshold=detail.get(threshold_key),
                    )
            if agreement.get("consensus_available"):
                dims = {**dims, "detector": "consensus"}
                builder.add(
                    "consensus_outlier_count",
                    agreement.get("consensus_outlier_count"),
                    metric_unit="rows",
                    dimensions=dims,
                    statistical_method="outlier_consensus",
                    sample_size=sample,
                    threshold=_num(agreement.get("consensus_threshold")),
                )
                builder.add(
                    "consensus_outlier_percentage",
                    agreement.get("consensus_outlier_percentage"),
                    metric_unit="percent",
                    dimensions=dims,
                    statistical_method="outlier_consensus",
                    sample_size=sample,
                    threshold=_num(agreement.get("consensus_threshold")),
                )
    builder.metadata = {"row_count": row_count, "columns_profiled": len(structural)}
    return builder.table(definition.title, definition.description)


def row_count_value(profiling: dict[str, Any]) -> int:
    summary = ((profiling.get("modules") or {}).get("structural") or {}).get("result", {}).get("dataset_summary") or {}
    return int(_num(summary.get("row_count")) or 0)


def build_missing_values(
    *,
    dataset: dict[str, Any],
    profiling: dict[str, Any],
    endpoint: str,
    analysis_id: str,
    version_id: str | None,
) -> AnalyticalTable:
    definition = _entity_def("missing_values")
    builder = _Builder(
        entity=definition.id,
        dataset_id=str(dataset["id"]),
        dataset_name=dataset.get("name"),
        analysis_id=analysis_id,
        endpoint=endpoint,
        version_id=version_id,
        data_freshness=profiling.get("generated_at"),
        engine="MissingValueProfiler",
    )
    result = ((profiling.get("modules") or {}).get("missing_values") or {}).get("result")
    if not isinstance(result, dict):
        return builder.table(definition.title, definition.description, available=False, reason="Missing-value profile is not available for this dataset.")
    summary = result.get("summary") or {}
    sample = int(_num(summary.get("total_cells")) or 0) or None
    for metric in ("total_cells", "missing_cells", "missing_percentage", "completeness_percentage", "complete_rows", "incomplete_rows", "fully_missing_rows", "complete_row_percentage", "affected_columns"):
        unit = "rows" if metric.endswith("rows") else ("cells" if metric.endswith("cells") else "percent" if "percentage" in metric else "columns")
        builder.add(metric, summary.get(metric), metric_unit=unit, statistical_method="missing_value_profile", sample_size=sample)
    for col in result.get("columns") or []:
        dims = {"column": col.get("column_name"), "severity": col.get("severity"), "business_critical": col.get("business_critical")}
        builder.add("column_missing_count", col.get("missing_count"), metric_unit="rows", dimensions=dims, statistical_method="missing_value_profile", notes=col.get("recommended_action"))
        builder.add("column_missing_percentage", col.get("missing_percentage"), metric_unit="percent", dimensions=dims, statistical_method="missing_value_profile", notes=col.get("recommended_action"))
        builder.add("column_completeness_percentage", col.get("completeness_percentage"), metric_unit="percent", dimensions=dims, statistical_method="missing_value_profile", notes=col.get("recommended_action"))
    builder.metadata = {"severity_summary": result.get("severity_summary") or {}}
    return builder.table(definition.title, definition.description)


def build_quality_dimensions(
    *,
    dataset: dict[str, Any],
    quality: dict[str, Any],
    endpoint: str,
    analysis_id: str,
    version_id: str | None,
) -> AnalyticalTable:
    definition = _entity_def("quality_dimensions")
    builder = _Builder(
        entity=definition.id,
        dataset_id=str(dataset["id"]),
        dataset_name=dataset.get("name"),
        analysis_id=analysis_id,
        endpoint=endpoint,
        version_id=version_id,
        data_freshness=quality.get("generated_at"),
        engine="DataQualityEngine",
    )
    builder.add(
        "overall_measured_quality_score",
        quality.get("overall_measured_quality_score"),
        metric_unit="percent",
        dimensions={"quality_grade": quality.get("quality_grade")},
        statistical_method="7-dimension quality scorer",
        notes=quality.get("disclaimer"),
    )
    for dim in quality.get("dimensions") or []:
        builder.add(
            "quality_dimension_score",
            dim.get("score"),
            metric_unit="percent",
            dimensions={
                "dimension": dim.get("dimension"),
                "measurement_type": dim.get("measurement_type"),
                "status": dim.get("status"),
            },
            statistical_method="7-dimension quality scorer",
            status=dim.get("status"),
            notes=dim.get("evidence"),
        )
    builder.metadata = {
        "measured_dimensions_count": quality.get("measured_dimensions_count"),
        "disclaimer": quality.get("disclaimer"),
    }
    return builder.table(definition.title, definition.description)


def build_validation_findings(
    *,
    dataset: dict[str, Any],
    validation: dict[str, Any],
    endpoint: str,
    analysis_id: str,
    version_id: str | None,
) -> AnalyticalTable:
    definition = _entity_def("validation_findings")
    builder = _Builder(
        entity=definition.id,
        dataset_id=str(dataset["id"]),
        dataset_name=dataset.get("name"),
        analysis_id=analysis_id,
        endpoint=endpoint,
        version_id=version_id,
        engine="SchemaValidator/ConstraintValidator/ContextualValidationEngine",
    )
    schema = validation.get("schema") or {}
    constraints = validation.get("constraints") or {}
    business = validation.get("business_rules") or {}

    for kind, report, unit_keys in (
        ("schema", schema, ("total_issues", "affected_rows", "affected_percentage")),
        ("constraint", constraints, ("failed_checks", "affected_rows", "affected_percentage")),
        ("business_rule", business, ("total_issues", "affected_rows", "affected_percentage")),
    ):
        summary = report.get("summary") or {}
        sample = _num(summary.get("total_rows"))
        for key in unit_keys:
            value = summary.get(key)
            if value is None and key == "total_issues":
                value = summary.get("total_issues")
            builder.add(
                f"{kind}_{key}",
                value,
                metric_unit="percent" if "percentage" in key else ("checks" if "checks" in key else ("issues" if "issues" in key else "rows")),
                dimensions={"validation_layer": kind},
                statistical_method=f"{kind}_validation",
                status=report.get("status"),
                sample_size=int(sample) if sample is not None else None,
            )

    for issue in business.get("issues") or []:
        dims = {
            "rule_id": issue.get("rule_id"),
            "rule_name": issue.get("name"),
            "severity": issue.get("severity"),
        }
        builder.add(
            "business_rule_affected_rows",
            issue.get("affected_rows"),
            metric_unit="rows",
            dimensions=dims,
            statistical_method="contextual_business_rules",
            threshold=0,
            notes=issue.get("business_impact"),
        )
        builder.add(
            "business_rule_excepted_rows",
            issue.get("excepted_rows"),
            metric_unit="rows",
            dimensions=dims,
            statistical_method="contextual_business_rules",
            notes="Rows covered by an auditable rule exception or accepted business event.",
        )
    for event in business.get("contextual_events") or []:
        builder.add(
            "contextual_event_affected_rows",
            event.get("affected_rows"),
            metric_unit="rows",
            dimensions={"event_type": event.get("event_type"), "disposition": event.get("disposition")},
            statistical_method="contextual_business_rules",
            notes=event.get("evidence"),
        )
    builder.metadata = {
        "schema_status": schema.get("status"),
        "constraints_status": constraints.get("status"),
        "business_rules_status": business.get("status"),
    }
    return builder.table(definition.title, definition.description)


def build_correlations(
    *,
    dataset: dict[str, Any],
    relationships: dict[str, Any],
    endpoint: str,
    analysis_id: str,
    version_id: str | None,
) -> AnalyticalTable:
    definition = _entity_def("correlations")
    builder = _Builder(
        entity=definition.id,
        dataset_id=str(dataset["id"]),
        dataset_name=dataset.get("name"),
        analysis_id=analysis_id,
        endpoint=endpoint,
        version_id=version_id,
        engine="FeatureIntelligenceEngine/RelationshipProfiler",
    )
    base = relationships.get("base_relationships") or {}
    settings = base.get("settings") or {}
    coefficient_threshold = _num(settings.get("correlation_threshold"))
    for row in base.get("numeric_relationships") or []:
        dims = {
            "column_a": row.get("column_a"),
            "column_b": row.get("column_b"),
            "method": row.get("method"),
            "strength": row.get("strength"),
            "direction": row.get("direction"),
            "high_correlation": row.get("high_correlation"),
        }
        sample = _num(row.get("observations"))
        builder.add(
            "correlation_coefficient",
            row.get("coefficient"),
            metric_unit="correlation_coefficient",
            dimensions=dims,
            statistical_method=f"{row.get('method')}_correlation",
            sample_size=int(sample) if sample is not None else None,
            threshold=coefficient_threshold,
            p_value=row.get("p_value"),
            adjusted_p_value=row.get("adjusted_p_value"),
            statistically_significant=row.get("statistically_significant"),
        )
    for row in base.get("categorical_relationships") or []:
        dims = {
            "column_a": row.get("column_a"),
            "column_b": row.get("column_b"),
            "method": row.get("method"),
            "assumptions_met": row.get("assumptions_met"),
        }
        sample = _num(row.get("observations"))
        builder.add(
            "cramers_v",
            row.get("cramers_v"),
            metric_unit="association_strength",
            dimensions=dims,
            statistical_method=str(row.get("method") or "chi_square"),
            sample_size=int(sample) if sample is not None else None,
            p_value=row.get("p_value"),
            adjusted_p_value=row.get("adjusted_p_value"),
            statistically_significant=row.get("statistically_significant"),
            notes=f"chi_square={row.get('chi_square')}, dof={row.get('degrees_of_freedom')}, minimum_expected_count={row.get('minimum_expected_count')}",
        )
    for row in relationships.get("numeric_categorical_relationships") or []:
        effect = row.get("effect_size") or {}
        builder.add(
            "effect_size",
            effect.get("value"),
            metric_unit=str(effect.get("metric") or "effect_size"),
            dimensions={
                "numeric_column": row.get("numeric_column"),
                "categorical_column": row.get("categorical_column"),
                "method": row.get("method"),
            },
            statistical_method=str(row.get("method") or "group_comparison"),
            p_value=row.get("p_value"),
            statistically_significant=row.get("statistically_significant"),
        )
    builder.metadata = {
        "numeric_columns": base.get("numeric_columns") or [],
        "categorical_columns": base.get("categorical_columns") or [],
        "summary": base.get("summary") or {},
        "settings": settings,
        "interpretation_warning": base.get("interpretation_warning"),
    }
    return builder.table(definition.title, definition.description)


def build_anomaly_summary(
    *,
    dataset: dict[str, Any],
    anomalies: dict[str, Any],
    endpoint: str,
    analysis_id: str,
    version_id: str | None,
) -> AnalyticalTable:
    definition = _entity_def("anomaly_summary")
    builder = _Builder(
        entity=definition.id,
        dataset_id=str(dataset["id"]),
        dataset_name=dataset.get("name"),
        analysis_id=analysis_id,
        endpoint=endpoint,
        version_id=version_id,
        engine="AnomalyIntelligenceEngine",
    )
    records_analyzed = _num(anomalies.get("records_analyzed"))
    sampling_applied = bool(anomalies.get("sampling_applied"))
    builder.sampling = SamplingMetadata(
        sampled=sampling_applied,
        method="engine sampling" if sampling_applied else None,
        sample_size=int(records_analyzed) if records_analyzed is not None else None,
        population_size=int(_num(dataset.get("row_count")) or 0) if sampling_applied else None,
        note="Anomaly detector ran on a sample." if sampling_applied else "All records analyzed.",
    )
    comparison = anomalies.get("method_comparison") or {}
    for key, unit in (
        ("isolation_forest_flagged", "rows"),
        ("lof_flagged", "rows"),
        ("lof_evaluated_rows", "rows"),
        ("robust_distance_flagged", "rows"),
        ("consensus_flagged_2plus", "rows"),
    ):
        if key in comparison:
            builder.add(key, comparison.get(key), metric_unit=unit, statistical_method="anomaly_method_comparison", sample_size=int(records_analyzed) if records_analyzed is not None else None, aggregation_method="full result")
    multivariate = anomalies.get("multivariate") or {}
    for item in (multivariate.get("anomalies") or [])[:500]:
        methods = item.get("methods_flagged") or []
        affected = item.get("affected_features") or []
        builder.add(
            "anomaly_score",
            item.get("anomaly_score"),
            metric_unit="score",
            dimensions={
                "row_index": item.get("row_index"),
                "classification": item.get("classification"),
                "methods_flagged": ",".join(str(m) for m in methods),
                "affected_features": ",".join(str(f) for f in affected),
            },
            statistical_method="multivariate_anomaly_consensus",
            notes=item.get("business_context"),
        )
    builder.metadata = {
        "records_analyzed": anomalies.get("records_analyzed"),
        "sampling_applied": sampling_applied,
        "features_used": anomalies.get("features_used") or [],
        "methods": multivariate.get("methods") or {},
        "raw_feature_values_excluded": True,
    }
    return builder.table(definition.title, definition.description)


def build_temporal_analysis(
    *,
    dataset: dict[str, Any],
    temporal: dict[str, Any],
    endpoint: str,
    analysis_id: str,
) -> AnalyticalTable:
    definition = _entity_def("temporal_analysis")
    builder = _Builder(
        entity=definition.id,
        dataset_id=str(dataset["id"]),
        dataset_name=dataset.get("name"),
        analysis_id=analysis_id,
        endpoint=endpoint,
        version_id=dataset.get("active_version_id"),
        engine="TemporalIntelligenceEngine",
    )
    if temporal.get("status") != "completed":
        return builder.table(
            definition.title,
            definition.description,
            available=False,
            reason=str(temporal.get("reason") or "Temporal analysis is not applicable to this dataset."),
        )
    total_periods = _num(temporal.get("total_periods"))
    series = temporal.get("series") or []
    sampled = bool(total_periods is not None and len(series) < int(total_periods))
    builder.sampling = SamplingMetadata(
        sampled=sampled,
        method="last_180_periods" if sampled else None,
        sample_size=len(series),
        population_size=int(total_periods) if total_periods is not None else None,
        note="The backend returns the latest 180 periods for charting." if sampled else "All periods shown.",
    )
    trend = temporal.get("trend") or {}
    change_point = temporal.get("change_point") or {}
    readiness = temporal.get("forecasting_readiness") or {}
    for metric, value in (
        ("trend_slope_per_period", trend.get("slope_per_period")),
        ("trend_r_squared", trend.get("r_squared")),
        ("trend_p_value", trend.get("p_value")),
    ):
        builder.add(
            metric,
            value,
            dimensions={"date_column": temporal.get("date_column"), "value_column": temporal.get("value_column"), "frequency": temporal.get("frequency"), "direction": trend.get("direction")},
            statistical_method="ols_trend",
            sample_size=int(total_periods) if total_periods is not None else None,
        )
    builder.add(
        "series_length",
        len(series),
        metric_unit="periods",
        dimensions={"date_column": temporal.get("date_column")},
        statistical_method="temporal_profile",
        sample_size=int(total_periods) if total_periods is not None else None,
    )
    if change_point:
        builder.add(
            "change_point_before_mean",
            change_point.get("before_mean"),
            dimensions={"date_column": temporal.get("date_column"), "timestamp": change_point.get("timestamp")},
            statistical_method="cusum_change_point",
            sample_size=int(total_periods) if total_periods is not None else None,
        )
        builder.add(
            "change_point_after_mean",
            change_point.get("after_mean"),
            dimensions={"date_column": temporal.get("date_column"), "timestamp": change_point.get("timestamp")},
            statistical_method="cusum_change_point",
            sample_size=int(total_periods) if total_periods is not None else None,
        )
        builder.add(
            "change_point_cusum_peak",
            change_point.get("cusum_peak"),
            dimensions={"date_column": temporal.get("date_column"), "timestamp": change_point.get("timestamp")},
            statistical_method="cusum_change_point",
            sample_size=int(total_periods) if total_periods is not None else None,
        )
    for point in series:
        dims = {"date_column": temporal.get("date_column")}
        builder.add(
            "observed_value",
            point.get("value"),
            metric_unit=str(temporal.get("metric_label") or "value"),
            dimensions=dims,
            timestamp=point.get("timestamp"),
            statistical_method="resampled_aggregation",
            aggregation_method=temporal.get("aggregation"),
        )
        builder.add(
            "rolling_mean",
            point.get("rolling_mean"),
            metric_unit=str(temporal.get("metric_label") or "value"),
            dimensions=dims,
            timestamp=point.get("timestamp"),
            statistical_method="rolling_mean",
            aggregation_method=temporal.get("aggregation"),
        )
    builder.metadata = {
        "metric_label": temporal.get("metric_label"),
        "aggregation": temporal.get("aggregation"),
        "frequency": temporal.get("frequency"),
        "total_periods": temporal.get("total_periods"),
        "forecasting_readiness": readiness,
        "date_column": temporal.get("date_column"),
    }
    return builder.table(definition.title, definition.description)


def build_decision_sensitivity(
    *,
    dataset: dict[str, Any],
    artifact: dict[str, Any],
    endpoint: str,
) -> AnalyticalTable:
    definition = _entity_def("decision_sensitivity")
    artifact_id = artifact.get("id")
    payload = artifact.get("payload") or {}
    analysis_id = f"decision_sensitivity:{artifact_id}"
    builder = _Builder(
        entity=definition.id,
        dataset_id=str(dataset["id"]),
        dataset_name=dataset.get("name"),
        analysis_id=analysis_id,
        endpoint=endpoint,
        version_id=artifact.get("version_id") or dataset.get("active_version_id"),
        data_freshness=artifact.get("created_at"),
        artifact_kind="decision",
        artifact_id=artifact_id,
        engine="DecisionStudioEngine",
    )
    if payload.get("status") != "completed":
        return builder.table(definition.title, definition.description, available=False, reason="The latest decision simulation did not complete.")
    mc = payload.get("uncertainty_monte_carlo") or {}
    dims = {"scenario_type": payload.get("scenario_type"), "metric_name": payload.get("metric_name")}
    for metric, unit in (
        ("baseline_outcome", "outcome_value"),
        ("proposed_outcome", "outcome_value"),
        ("estimated_improvement", "outcome_value"),
        ("estimated_improvement_pct", "percent"),
        ("monte_carlo_mean", "outcome_value"),
        ("monte_carlo_p05", "outcome_value"),
        ("monte_carlo_p50", "outcome_value"),
        ("monte_carlo_p95", "outcome_value"),
        ("prob_beat_baseline_pct", "percent"),
    ):
        if metric == "baseline_outcome":
            value = payload.get("baseline_outcome")
        elif metric == "proposed_outcome":
            value = payload.get("proposed_outcome")
        elif metric == "estimated_improvement":
            value = payload.get("estimated_improvement")
        elif metric == "estimated_improvement_pct":
            value = payload.get("estimated_improvement_pct")
        else:
            key = metric.replace("monte_carlo_", "")
            value = mc.get(key) if key != "prob_beat_baseline_pct" else mc.get("prob_beat_baseline_pct")
        builder.add(
            metric,
            value,
            metric_unit=unit,
            dimensions={**dims, "trials": mc.get("trials")},
            experiment_id=artifact_id,
            statistical_method="what_if_monte_carlo" if metric != "estimated_improvement" else "deterministic_scenario",
            sample_size=int(_num(mc.get("trials")) or 0) or None,
            aggregation_method="monte_carlo_2000_trials" if metric.startswith(("monte_carlo", "prob_")) else "deterministic",
            notes=payload.get("disclaimer"),
        )
    for lever in payload.get("sensitivity_tornado") or []:
        builder.add(
            "sensitivity_swing",
            lever.get("swing"),
            metric_unit="outcome_value",
            dimensions={"lever": lever.get("lever"), **dims},
            experiment_id=artifact_id,
            statistical_method="one_at_a_time_sensitivity",
            baseline_value=lever.get("low_minus_10pp"),
            observed_value=lever.get("high_plus_10pp"),
            aggregation_method="plus_minus_10_percentage_points",
        )
    builder.metadata = {
        "inputs": payload.get("inputs") or {},
        "assumptions": payload.get("assumptions") or [],
        "supported_scenarios": payload.get("supported_scenarios") or [],
        "tornado_definitions": {"low": "lever minus 10 percentage points", "high": "lever plus 10 percentage points", "swing": "absolute difference between high and low outcomes"},
    }
    return builder.table(definition.title, definition.description)


def build_decision_allocation(
    *,
    dataset: dict[str, Any],
    artifact: dict[str, Any],
    endpoint: str,
) -> AnalyticalTable:
    definition = _entity_def("decision_allocation")
    artifact_id = artifact.get("id")
    payload = artifact.get("payload") or {}
    builder = _Builder(
        entity=definition.id,
        dataset_id=str(dataset["id"]),
        dataset_name=dataset.get("name"),
        analysis_id=f"decision_allocation:{artifact_id}",
        endpoint=endpoint,
        version_id=artifact.get("version_id") or dataset.get("active_version_id"),
        data_freshness=artifact.get("created_at"),
        artifact_kind="optimization",
        artifact_id=artifact_id,
        engine="DecisionStudioEngine",
    )
    if payload.get("status") != "completed":
        return builder.table(definition.title, definition.description, available=False, reason=str(payload.get("reason") or "The latest optimization did not complete."))
    dims = {
        "group_column": payload.get("group_column"),
        "value_column": payload.get("value_column"),
        "method": payload.get("method"),
    }
    builder.add(
        "estimated_lift_pct",
        payload.get("estimated_lift_pct"),
        metric_unit="percent",
        dimensions=dims,
        experiment_id=artifact_id,
        statistical_method="linear_programming",
        aggregation_method="highs",
        notes=payload.get("disclaimer"),
    )
    builder.add("baseline_equal_score", payload.get("baseline_equal_score"), metric_unit="score", dimensions=dims, experiment_id=artifact_id, statistical_method="linear_programming", aggregation_method="equal_split_baseline")
    builder.add("optimized_score", payload.get("optimized_score"), metric_unit="score", dimensions=dims, experiment_id=artifact_id, statistical_method="linear_programming", aggregation_method="highs")
    for allocation in payload.get("allocations") or []:
        seg_dims = {**dims, "segment": allocation.get("segment")}
        builder.add(
            "recommended_budget",
            allocation.get("recommended_budget"),
            metric_unit="budget_units",
            dimensions=seg_dims,
            experiment_id=artifact_id,
            statistical_method="linear_programming",
            baseline_value=allocation.get("baseline_equal_budget"),
            observed_value=allocation.get("observed_mean"),
            threshold=payload.get("total_budget"),
            sample_size=int(_num(allocation.get("observations")) or 0) or None,
            notes=f"budget_share_pct={allocation.get('budget_share_pct')}",
        )
    builder.metadata = {
        "constraints": payload.get("constraints") or {},
        "total_budget": payload.get("total_budget"),
        "allocations": payload.get("allocations") or [],
    }
    return builder.table(definition.title, definition.description)


def build_decision_trust(
    *,
    dataset: dict[str, Any],
    artifact: dict[str, Any],
    endpoint: str,
) -> AnalyticalTable:
    definition = _entity_def("decision_trust")
    artifact_id = artifact.get("id")
    payload = artifact.get("payload") or {}
    builder = _Builder(
        entity=definition.id,
        dataset_id=str(dataset["id"]),
        dataset_name=dataset.get("name"),
        analysis_id=f"decision_trust:{artifact_id}",
        endpoint=endpoint,
        version_id=artifact.get("version_id") or dataset.get("active_version_id"),
        data_freshness=artifact.get("created_at"),
        artifact_kind="trust",
        artifact_id=artifact_id,
        engine="DecisionStudioEngine",
    )
    if payload.get("status") != "completed":
        return builder.table(definition.title, definition.description, available=False, reason="Trust gates have not been evaluated.")
    builder.add(
        "recommendation_stability_score",
        payload.get("recommendation_stability_score"),
        metric_unit="score_0_100",
        statistical_method="perturbation_stability",
        status=payload.get("trust_status"),
        notes=payload.get("guidance"),
    )
    for gate in payload.get("gates") or []:
        builder.add(
            "trust_gate_status",
            gate.get("status"),
            dimensions={"gate": gate.get("gate"), "threshold_text": gate.get("threshold"), "observed_text": gate.get("observed")},
            statistical_method="trust_gate",
            status=gate.get("status"),
            notes=payload.get("guidance"),
        )
    for test in payload.get("perturbation_tests") or []:
        builder.add(
            "perturbation_metric_shift",
            test.get("metric_shift_pct"),
            metric_unit="percent",
            dimensions={"perturbation": test.get("perturbation")},
            statistical_method="perturbation_stability_test",
            threshold=5.0,
            status="stable" if test.get("stable") else "sensitive",
            notes="The engine marks a perturbation stable when the mean shift is below 5%.",
        )
    builder.metadata = {
        "gates": payload.get("gates") or [],
        "perturbation_tests": payload.get("perturbation_tests") or [],
        "trust_status": payload.get("trust_status"),
        "evidence_sufficient": payload.get("evidence_sufficient"),
    }
    return builder.table(definition.title, definition.description)


def build_ml_experiments(
    *,
    dataset: dict[str, Any],
    artifacts: list[dict[str, Any]],
    endpoint: str,
) -> AnalyticalTable:
    definition = _entity_def("ml_experiments")
    builder = _Builder(
        entity=definition.id,
        dataset_id=str(dataset["id"]),
        dataset_name=dataset.get("name"),
        analysis_id=f"ml_experiments:{dataset['id']}",
        endpoint=endpoint,
        version_id=dataset.get("active_version_id"),
        artifact_kind="ml",
        engine="MLStudioEngine",
    )
    if not artifacts:
        return builder.table(definition.title, definition.description, available=False, reason="No ML experiments are recorded for this dataset.")
    for artifact in artifacts:
        payload = artifact.get("payload") or {}
        experiment_id = str(payload.get("experiment_id") or artifact.get("id"))
        created = artifact.get("created_at")
        target = payload.get("target_column")
        task_type = payload.get("task_type")
        best_model = payload.get("best_model")
        for entry in payload.get("leaderboard") or []:
            model_dims = {
                "experiment_id": experiment_id,
                "model_name": entry.get("model_name"),
                "best_model": best_model,
                "target_column": target,
                "task_type": task_type,
                "is_best": entry.get("model_name") == best_model,
            }
            builder.add(
                "model_selection_score",
                entry.get("selection_score"),
                metric_unit="score",
                dimensions=model_dims,
                experiment_id=experiment_id,
                timestamp=created,
                statistical_method="model_benchmark",
                notes=f"training_seconds={entry.get('training_seconds')}",
            )
            for metric, value in (entry.get("test_metrics") or {}).items():
                builder.add(
                    f"test_{metric}",
                    value,
                    metric_unit="metric",
                    dimensions=model_dims,
                    experiment_id=experiment_id,
                    timestamp=created,
                    statistical_method="held_out_test",
                )
    builder.metadata = {
        "artifact_id": artifacts[0].get("id") if artifacts else None,
        "experiment_count": len({(a.get("payload") or {}).get("experiment_id") or a.get("id") for a in artifacts}),
        "raw_artifacts_excluded": True,
    }
    return builder.table(definition.title, definition.description)


def unavailable_table(
    *,
    entity: str,
    dataset_id: str,
    dataset_name: str | None,
    version_id: str | None,
    endpoint: str,
    reason: str,
) -> AnalyticalTable:
    definition = _entity_def(entity)
    builder = _Builder(
        entity=entity,
        dataset_id=dataset_id,
        dataset_name=dataset_name,
        analysis_id=f"{entity}:{dataset_id}:unavailable",
        endpoint=endpoint,
        version_id=version_id,
    )
    return builder.table(definition.title, definition.description, available=False, reason=reason)

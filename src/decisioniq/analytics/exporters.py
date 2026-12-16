"""CSV and JSON serialization for canonical analytical tables.

CSV output is flat: fixed canonical fields plus one ``dim_<name>`` column per
dimension key. Text cells that start with a spreadsheet formula marker are
prefixed with a single quote to prevent CSV formula injection.
"""

from __future__ import annotations

import csv
import io
import json
from typing import Any

from .schemas import AnalyticalRecord, AnalyticalTable

RECORD_EXPORT_COLUMNS = [
    "schema_version",
    "dataset_id",
    "analysis_id",
    "experiment_id",
    "metric_id",
    "metric_value",
    "metric_unit",
    "timestamp",
    "statistical_method",
    "sample_size",
    "baseline_value",
    "observed_value",
    "threshold",
    "p_value",
    "adjusted_p_value",
    "statistically_significant",
    "status",
    "data_freshness",
    "aggregation_method",
    "sampling_sampled",
    "sampling_method",
    "sampling_sample_size",
    "sampling_population_size",
    "source_system",
    "source_endpoint",
    "source_engine",
    "source_artifact_kind",
    "source_artifact_id",
    "notes",
]

_FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")


def _csv_safe(value: Any) -> Any:
    if value is None:
        return ""
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (list, dict)):
        return json.dumps(value, ensure_ascii=False, sort_keys=True)
    if isinstance(value, str) and value.startswith(_FORMULA_PREFIXES):
        return "'" + value
    return value


def flatten_record(record: AnalyticalRecord) -> dict[str, Any]:
    """Flatten one canonical record to a single tabular row."""

    row: dict[str, Any] = {
        "schema_version": record.schema_version,
        "dataset_id": record.dataset_id,
        "analysis_id": record.analysis_id,
        "experiment_id": record.experiment_id,
        "metric_id": record.metric_id,
        "metric_value": record.metric_value,
        "metric_unit": record.metric_unit,
        "timestamp": record.timestamp,
        "statistical_method": record.statistical_method,
        "sample_size": record.sample_size,
        "baseline_value": record.baseline_value,
        "observed_value": record.observed_value,
        "threshold": record.threshold,
        "p_value": record.p_value,
        "adjusted_p_value": record.adjusted_p_value,
        "statistically_significant": record.statistically_significant,
        "status": record.status,
        "data_freshness": record.data_freshness,
        "aggregation_method": record.aggregation_method,
        "sampling_sampled": record.sampling.sampled,
        "sampling_method": record.sampling.method,
        "sampling_sample_size": record.sampling.sample_size,
        "sampling_population_size": record.sampling.population_size,
        "source_system": record.source.system,
        "source_endpoint": record.source.endpoint,
        "source_engine": record.source.engine,
        "source_artifact_kind": record.source.artifact_kind,
        "source_artifact_id": record.source.artifact_id,
        "notes": record.notes,
    }
    for key in sorted(record.dimension_values):
        row[f"dim_{key}"] = record.dimension_values[key]
    return row


def records_to_flat_rows(records: list[AnalyticalRecord]) -> list[dict[str, Any]]:
    return [flatten_record(record) for record in records]


def table_to_csv(table: AnalyticalTable) -> str:
    """Serialize an analytical table to deterministic flat CSV."""

    rows = records_to_flat_rows(table.records)
    dimension_columns: list[str] = []
    for row in rows:
        for key in row:
            if key.startswith("dim_") and key not in dimension_columns:
                dimension_columns.append(key)
    dimension_columns.sort()
    columns = RECORD_EXPORT_COLUMNS + dimension_columns

    buffer = io.StringIO()
    writer = csv.DictWriter(buffer, fieldnames=columns, extrasaction="ignore", lineterminator="\n")
    writer.writeheader()
    for row in rows:
        writer.writerow({column: _csv_safe(row.get(column)) for column in columns})
    return buffer.getvalue()

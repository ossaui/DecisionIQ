"""Canonical analytical contracts and exports for DecisionIQ.

The canonical layer sits between the statistical engines and any consumer:
native DecisionIQ visualizations, CSV/JSON exports, Grafana OSS, and Apache Superset.
It does not change the existing FastAPI endpoints or statistical methods.
"""

from .schemas import (
    ANALYTICAL_SCHEMA_VERSION,
    AnalyticalCatalog,
    AnalyticalColumn,
    AnalyticalRecord,
    AnalyticalTable,
    EntityDefinition,
    SamplingMetadata,
    SourceInfo,
)
from .exporters import RECORD_EXPORT_COLUMNS, flatten_record, records_to_flat_rows, table_to_csv

__all__ = [
    "ANALYTICAL_SCHEMA_VERSION",
    "AnalyticalCatalog",
    "AnalyticalColumn",
    "AnalyticalRecord",
    "AnalyticalTable",
    "EntityDefinition",
    "SamplingMetadata",
    "SourceInfo",
    "RECORD_EXPORT_COLUMNS",
    "flatten_record",
    "records_to_flat_rows",
    "table_to_csv",
]

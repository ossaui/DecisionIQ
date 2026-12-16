"""Pydantic schemas for the provider-independent analytical data contract."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

ANALYTICAL_SCHEMA_VERSION = "decisioniq.analytical.v1"

JsonScalar = str | int | float | bool | None


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class SamplingMetadata(BaseModel):
    """Disclose whether a consumer sees the full population or a sample."""

    model_config = ConfigDict(extra="forbid")

    sampled: bool = False
    method: str | None = None
    sample_size: int | None = None
    population_size: int | None = None
    seed: int | None = None
    note: str | None = None


class SourceInfo(BaseModel):
    """Trace every canonical record back to the engine and artifact that produced it."""

    model_config = ConfigDict(extra="forbid")

    system: str = "decisioniq"
    endpoint: str
    artifact_kind: str | None = None
    artifact_id: str | None = None
    engine: str | None = None


class AnalyticalRecord(BaseModel):
    """One metric observation. Rows can be flattened to CSV without engine-specific logic."""

    model_config = ConfigDict(extra="forbid")

    schema_version: str = ANALYTICAL_SCHEMA_VERSION
    dataset_id: str
    analysis_id: str
    experiment_id: str | None = None
    metric_id: str
    metric_value: JsonScalar = None
    metric_unit: str | None = None
    dimension_values: dict[str, JsonScalar] = Field(default_factory=dict)
    timestamp: str | None = None
    statistical_method: str | None = None
    sample_size: int | None = None
    baseline_value: float | None = None
    observed_value: float | None = None
    threshold: float | None = None
    p_value: float | None = None
    adjusted_p_value: float | None = None
    statistically_significant: bool | None = None
    status: str | None = None
    data_freshness: str | None = None
    aggregation_method: str | None = None
    sampling: SamplingMetadata = Field(default_factory=SamplingMetadata)
    source: SourceInfo
    notes: str | None = None


class AnalyticalColumn(BaseModel):
    """Stable tabular column description for BI and export consumers."""

    model_config = ConfigDict(extra="forbid")

    name: str
    dtype: Literal["string", "integer", "number", "boolean", "datetime", "json"]
    role: Literal["metric", "dimension", "metadata"]
    unit: str | None = None
    description: str | None = None
    nullable: bool = True


class AnalyticalTable(BaseModel):
    """Versioned analytical result set. Not tied to Recharts or any visualization library."""

    model_config = ConfigDict(extra="forbid")

    schema_version: str = ANALYTICAL_SCHEMA_VERSION
    entity: str
    title: str
    description: str
    dataset_id: str
    dataset_name: str | None = None
    version_id: str | None = None
    analysis_id: str
    generated_at: str = Field(default_factory=utc_now_iso)
    data_freshness: str | None = None
    available: bool = True
    reason: str | None = None
    columns: list[AnalyticalColumn] = Field(default_factory=list)
    records: list[AnalyticalRecord] = Field(default_factory=list)
    sampling: SamplingMetadata = Field(default_factory=SamplingMetadata)
    source: SourceInfo
    metadata: dict[str, Any] = Field(default_factory=dict)


class EntityDefinition(BaseModel):
    """Catalog entry that tells BI tools which canonical tables exist."""

    model_config = ConfigDict(extra="forbid")

    id: str
    title: str
    description: str
    granularity: str
    suitable_for: list[str] = Field(default_factory=list)
    requires_artifact: str | None = None
    notes: str | None = None


class AnalyticalCatalog(BaseModel):
    model_config = ConfigDict(extra="forbid")

    schema_version: str = ANALYTICAL_SCHEMA_VERSION
    dataset_id: str
    generated_at: str = Field(default_factory=utc_now_iso)
    entities: list[EntityDefinition] = Field(default_factory=list)

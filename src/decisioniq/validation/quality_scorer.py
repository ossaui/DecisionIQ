"""Multi-dimensional data quality engine distinguishing measured vs inferred/proxy quality."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

import numpy as np
import pandas as pd


class DataQualityEngine:
    """Compute the 7 DecisionIQ quality dimensions without fabricating ground-truth accuracy."""

    def __init__(self, reference_now: datetime | None = None):
        self.reference_now = reference_now or datetime.now(timezone.utc)

    def evaluate(
        self,
        df: pd.DataFrame,
        *,
        schema_report: dict[str, Any] | None = None,
        constraint_report: dict[str, Any] | None = None,
        consistency_report: dict[str, Any] | None = None,
        temporal_report: dict[str, Any] | None = None,
        primary_key: list[str] | None = None,
        foreign_key_checks: list[dict[str, Any]] | None = None,
        stale_threshold_days: int = 365,
    ) -> dict[str, Any]:
        """Compute measured and proxy quality scores across 7 dimensions."""
        if df.empty:
            raise ValueError("Cannot score data quality for an empty dataset.")

        rows, cols = df.shape
        total_cells = rows * cols

        # 1. Completeness (MEASURED)
        missing_cells = int(df.isna().sum().sum())
        completeness_score = round((1.0 - missing_cells / total_cells) * 100.0, 2) if total_cells else 0.0

        # 2. Validity (MEASURED when schema/constraint reports exist, else INFERRED via basic finite/non-blank checks)
        validity_measured = schema_report is not None or constraint_report is not None
        if validity_measured:
            invalid_rates = []
            if schema_report and schema_report.get("summary", {}).get("affected_percentage") is not None:
                invalid_rates.append(float(schema_report["summary"]["affected_percentage"]))
            if constraint_report and constraint_report.get("summary", {}).get("affected_percentage") is not None:
                invalid_rates.append(float(constraint_report["summary"]["affected_percentage"]))
            combined_invalid = min(100.0, max(invalid_rates) if invalid_rates else 0.0)
            validity_score = round(100.0 - combined_invalid, 2)
        else:
            # Structural proxy: infinite numerics or blank whitespace strings
            bad_cells = 0
            for col in df.columns:
                s = df[col]
                if pd.api.types.is_numeric_dtype(s) and not pd.api.types.is_bool_dtype(s):
                    bad_cells += int(np.isinf(s.to_numpy(dtype=float, na_value=np.nan)).sum())
                elif pd.api.types.is_object_dtype(s) or pd.api.types.is_string_dtype(s):
                    bad_cells += int(s.dropna().astype(str).str.strip().eq("").sum())
            validity_score = round((1.0 - bad_cells / max(1, total_cells)) * 100.0, 2)

        # 3. Uniqueness (MEASURED)
        dup_rows = int(df.duplicated().sum())
        row_uniqueness = (1.0 - dup_rows / rows) * 100.0
        pk_dup_rate = 0.0
        if primary_key and all(c in df.columns for c in primary_key):
            pk_dup_rate = float(df[primary_key].duplicated().mean() * 100.0)
            uniqueness_score = round(max(0.0, min(row_uniqueness, 100.0 - pk_dup_rate)), 2)
        else:
            uniqueness_score = round(row_uniqueness, 2)

        # 4. Consistency (MEASURED via consistency engine if supplied, else INFERRED via basic contradiction checks)
        if consistency_report is not None:
            consistency_score = float(consistency_report.get("consistency_score", 100.0))
            consistency_kind = "measured"
        else:
            consistency_score = 100.0
            consistency_kind = "not_evaluated"

        # 5. Accuracy Proxies (ALWAYS PROXY unless authoritative ground-truth exists)
        # Uses extreme outliers / impossible signs / blank tokens as proxies, explicitly labeled as proxy!
        proxy_flags = 0
        num_cols = df.select_dtypes(include=["integer", "floating"]).columns
        for col in num_cols:
            vals = df[col].replace([np.inf, -np.inf], np.nan).dropna()
            if len(vals) >= 10 and vals.nunique() > 2:
                med = float(vals.median())
                mad = float((vals - med).abs().median())
                if mad > 0:
                    mod_z = 0.67448975 * (vals - med).abs() / mad
                    proxy_flags += int((mod_z > 6.0).sum())
        accuracy_proxy_score = round(max(0.0, 100.0 - (proxy_flags / max(1, rows * max(1, len(num_cols)))) * 100.0), 2)

        # 6. Timeliness (MEASURED from temporal columns when present, else NOT APPLICABLE)
        timeliness_score: float | None = None
        timeliness_status = "not_applicable"
        latest_ts: str | None = None
        age_days: int | None = None
        dt_cols = [c for c in df.columns if pd.api.types.is_datetime64_any_dtype(df[c])]
        if not dt_cols and temporal_report and temporal_report.get("date_columns"):
            dt_cols = [c for c in temporal_report["date_columns"] if c in df.columns]
        if dt_cols:
            parsed_maxes = []
            for c in dt_cols:
                parsed = pd.to_datetime(df[c], errors="coerce", utc=True).dropna()
                if not parsed.empty:
                    parsed_maxes.append(parsed.max())
            if parsed_maxes:
                max_dt = max(parsed_maxes).to_pydatetime()
                latest_ts = max_dt.isoformat()
                age_days = max(0, (self.reference_now - max_dt).days)
                timeliness_status = "measured"
                if age_days <= stale_threshold_days:
                    timeliness_score = 100.0
                else:
                    # Gradual decay beyond threshold, bounded at 20
                    excess_years = (age_days - stale_threshold_days) / 365.0
                    timeliness_score = round(max(20.0, 100.0 - excess_years * 15.0), 2)

        # 7. Referential Integrity (MEASURED if multi-table FK checks supplied, else NOT APPLICABLE)
        ref_score: float | None = None
        ref_status = "not_applicable"
        if foreign_key_checks:
            ref_status = "measured"
            orphan_rates = [float(c.get("orphan_percentage", 0.0)) for c in foreign_key_checks]
            ref_score = round(max(0.0, 100.0 - float(np.mean(orphan_rates))), 2)
        elif consistency_report and consistency_report.get("referential_integrity_issues"):
            ref_status = "measured"
            ref_score = round(max(0.0, 100.0 - min(100.0, len(consistency_report["referential_integrity_issues"]) * 10.0)), 2)

        dimensions = [
            {
                "dimension": "completeness",
                "score": completeness_score,
                "measurement_type": "measured",
                "status": "evaluated",
                "evidence": f"{missing_cells:,} missing cells out of {total_cells:,} total cells.",
            },
            {
                "dimension": "validity",
                "score": validity_score,
                "measurement_type": "measured" if validity_measured else "inferred_proxy",
                "status": "evaluated",
                "evidence": (
                    "Derived from active schema and constraint validation contracts."
                    if validity_measured
                    else "Estimated from physical finiteness and non-blank checks (no active contract supplied)."
                ),
            },
            {
                "dimension": "uniqueness",
                "score": uniqueness_score,
                "measurement_type": "measured",
                "status": "evaluated",
                "evidence": f"{dup_rows:,} exact duplicate rows ({dup_rows / rows * 100:.2f}%).",
            },
            {
                "dimension": "consistency",
                "score": consistency_score if consistency_kind == "measured" else None,
                "measurement_type": consistency_kind,
                "status": "evaluated" if consistency_kind == "measured" else "not_applicable",
                "evidence": (
                    f"{consistency_report['summary']['total_issues']} consistency checks flagged."
                    if consistency_report
                    else "Consistency engine has not been run yet."
                ),
            },
            {
                "dimension": "accuracy_proxies",
                "score": accuracy_proxy_score,
                "measurement_type": "inferred_proxy",
                "status": "evaluated",
                "evidence": (
                    f"{proxy_flags:,} extreme distribution anomalies (|modified Z| > 6). "
                    "True accuracy cannot be measured without an authoritative external ground truth."
                ),
            },
            {
                "dimension": "timeliness",
                "score": timeliness_score,
                "measurement_type": "measured" if timeliness_status == "measured" else "not_applicable",
                "status": timeliness_status,
                "evidence": (
                    f"Latest timestamp {latest_ts} ({age_days} days relative to reference date)."
                    if latest_ts
                    else "No datetime columns available to evaluate timeliness."
                ),
            },
            {
                "dimension": "referential_integrity",
                "score": ref_score,
                "measurement_type": "measured" if ref_status == "measured" else "not_applicable",
                "status": ref_status,
                "evidence": (
                    "Evaluated against configured foreign-key relationships."
                    if ref_status == "measured"
                    else "Single-table scope without configured foreign-key reference tables."
                ),
            },
        ]

        measured_scores = [
            d["score"]
            for d in dimensions
            if d["score"] is not None and d["measurement_type"] == "measured"
        ]
        overall_measured = round(float(np.mean(measured_scores)), 2) if measured_scores else None

        return {
            "overall_measured_quality_score": overall_measured,
            "quality_grade": (
                "A" if overall_measured and overall_measured >= 95
                else "B" if overall_measured and overall_measured >= 85
                else "C" if overall_measured and overall_measured >= 70
                else "D" if overall_measured is not None
                else "N/A"
            ),
            "measured_dimensions_count": len(measured_scores),
            "dimensions": dimensions,
            "disclaimer": (
                "Measured dimensions reflect objective structural, completeness, uniqueness, and contract checks. "
                "Accuracy proxies are statistical heuristics and must not be interpreted as verified ground-truth accuracy."
            ),
        }

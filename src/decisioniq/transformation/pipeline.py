"""Reversible transformation pipeline with dry-run preview, versioning, undo, and recipes."""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any, Literal

import numpy as np
import pandas as pd
from pydantic import BaseModel, ConfigDict, Field


TransformOp = Literal[
    "trim_whitespace",
    "normalize_case",
    "cast_dtype",
    "fill_missing",
    "drop_duplicates",
    "drop_rows_by_position",
    "clip_outliers",
    "standardize_category",
    "drop_columns",
]


class TransformationStep(BaseModel):
    model_config = ConfigDict(extra="forbid")

    step_id: str = Field(default_factory=lambda: f"tf_{uuid.uuid4().hex[:8]}")
    operation: TransformOp
    columns: list[str] = Field(default_factory=list)
    params: dict[str, Any] = Field(default_factory=dict)
    reason: str = ""
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


class TransformationPipeline:
    """Apply reversible transformations to a DataFrame copy, never mutating the raw input."""

    @staticmethod
    def _apply_step(df: pd.DataFrame, step: TransformationStep) -> tuple[pd.DataFrame, dict[str, Any]]:
        out = df.copy()
        op = step.operation
        cols = [c for c in step.columns if c in out.columns]
        rows_before, cols_before = out.shape
        cells_changed = 0

        if op == "trim_whitespace":
            for c in cols:
                before = out[c].copy()
                mask = out[c].notna()
                out.loc[mask, c] = out.loc[mask, c].astype(str).str.strip()
                cells_changed += int((before.astype(str) != out[c].astype(str)).sum())

        elif op == "normalize_case":
            mode = step.params.get("case", "lower")
            for c in cols:
                before = out[c].copy()
                mask = out[c].notna()
                s = out.loc[mask, c].astype(str).str.strip()
                if mode == "upper":
                    s = s.str.upper()
                elif mode == "title":
                    s = s.str.title()
                else:
                    s = s.str.lower()
                out.loc[mask, c] = s
                cells_changed += int((before.astype(str) != out[c].astype(str)).sum())

        elif op == "cast_dtype":
            target = step.params.get("target_dtype", "string")
            for c in cols:
                if target in {"float", "numeric"}:
                    out[c] = pd.to_numeric(out[c], errors="coerce")
                elif target == "integer":
                    out[c] = pd.to_numeric(out[c], errors="coerce").astype("Int64")
                elif target == "datetime":
                    out[c] = pd.to_datetime(out[c], errors="coerce")
                else:
                    out[c] = out[c].astype("string")
                cells_changed += rows_before

        elif op == "fill_missing":
            strategy = step.params.get("strategy", "constant")
            fill_val = step.params.get("value")
            for c in cols:
                na_count = int(out[c].isna().sum())
                if na_count == 0:
                    continue
                if strategy == "mean" and pd.api.types.is_numeric_dtype(out[c]):
                    out[c] = out[c].fillna(float(out[c].mean()))
                elif strategy == "median" and pd.api.types.is_numeric_dtype(out[c]):
                    out[c] = out[c].fillna(float(out[c].median()))
                elif strategy == "mode":
                    mode_series = out[c].dropna().mode()
                    if not mode_series.empty:
                        out[c] = out[c].fillna(mode_series.iloc[0])
                elif fill_val is not None:
                    out[c] = out[c].fillna(fill_val)
                cells_changed += na_count

        elif op == "drop_duplicates":
            subset = cols if cols else None
            keep = step.params.get("keep", "first")
            out = out.drop_duplicates(subset=subset, keep=keep).reset_index(drop=True)

        elif op == "drop_rows_by_position":
            positions = set(int(p) for p in step.params.get("positions", []) if 0 <= int(p) < len(out))
            keep_mask = [i not in positions for i in range(len(out))]
            out = out.loc[keep_mask].reset_index(drop=True)

        elif op == "clip_outliers":
            lower_q = float(step.params.get("lower_quantile", 0.01))
            upper_q = float(step.params.get("upper_quantile", 0.99))
            for c in cols:
                if pd.api.types.is_numeric_dtype(out[c]):
                    lo = float(out[c].quantile(lower_q))
                    hi = float(out[c].quantile(upper_q))
                    before = out[c].copy()
                    out[c] = out[c].clip(lower=lo, upper=hi)
                    cells_changed += int((before != out[c]).fillna(False).sum())

        elif op == "standardize_category":
            mapping = step.params.get("mapping", {})
            for c in cols:
                before = out[c].copy()
                out[c] = out[c].replace(mapping)
                cells_changed += int((before.astype(str) != out[c].astype(str)).sum())

        elif op == "drop_columns":
            out = out.drop(columns=cols)

        summary = {
            "step_id": step.step_id,
            "operation": op,
            "columns": cols,
            "rows_before": rows_before,
            "rows_after": len(out),
            "rows_removed": rows_before - len(out),
            "columns_before": cols_before,
            "columns_after": len(out.columns),
            "cells_modified_estimate": cells_changed,
        }
        return out, summary

    @classmethod
    def preview(cls, df: pd.DataFrame, step: TransformationStep) -> dict[str, Any]:
        """Dry-run a single transformation step and return impact summary & sample diff."""
        transformed, summary = cls._apply_step(df, step)
        sample_cols = step.columns[:4] if step.columns else list(map(str, df.columns[:4]))
        sample_cols = [c for c in sample_cols if c in df.columns and c in transformed.columns]
        before_sample = df[sample_cols].head(5).fillna("Null").astype(str).to_dict(orient="records") if sample_cols else []
        after_sample = transformed[sample_cols].head(5).fillna("Null").astype(str).to_dict(orient="records") if sample_cols else []
        return {
            "preview": True,
            "reversible": True,
            "summary": summary,
            "before_sample": before_sample,
            "after_sample": after_sample,
        }

    @classmethod
    def apply_recipe(cls, raw_df: pd.DataFrame, steps: list[TransformationStep]) -> tuple[pd.DataFrame, list[dict[str, Any]]]:
        """Replay a reproducible recipe from raw_df without mutating raw_df."""
        current = raw_df.copy()
        history: list[dict[str, Any]] = []
        for step in steps:
            current, summary = cls._apply_step(current, step)
            history.append(summary)
        return current, history

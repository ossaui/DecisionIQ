"""Data consistency and reconciliation engine detecting cross-column, entity, and schema conflicts."""

from __future__ import annotations

import re
from typing import Any

import numpy as np
import pandas as pd


class DataConsistencyEngine:
    """Detect contradictions, naming inconsistencies, entity conflicts, and reconciliation gaps."""

    @staticmethod
    def _normalize_label(val: str) -> str:
        return re.sub(r"[\s_\-]+", " ", val.strip().lower())

    def detect_category_inconsistencies(self, df: pd.DataFrame, max_cols: int = 20) -> list[dict[str, Any]]:
        """Detect inconsistent category casing, leading/trailing whitespace, or separator variants."""
        issues: list[dict[str, Any]] = []
        obj_cols = [
            c for c in df.columns
            if pd.api.types.is_object_dtype(df[c]) or pd.api.types.is_string_dtype(df[c]) or isinstance(df[c].dtype, pd.CategoricalDtype)
        ][:max_cols]

        for col in obj_cols:
            non_null = df[col].dropna().astype(str)
            if non_null.empty:
                continue
            unique_vals = non_null.unique()
            if len(unique_vals) < 2 or len(unique_vals) > 1000:
                continue

            buckets: dict[str, list[str]] = {}
            for val in unique_vals:
                norm = self._normalize_label(val)
                buckets.setdefault(norm, []).append(val)

            conflicts = {k: sorted(v) for k, v in buckets.items() if len(v) > 1}
            if conflicts:
                affected_vals = {v for variants in conflicts.values() for v in variants}
                affected_rows = int(non_null.isin(affected_vals).sum())
                issues.append(
                    {
                        "issue_type": "inconsistent_category_naming",
                        "severity": "medium",
                        "columns": [str(col)],
                        "affected_rows": affected_rows,
                        "affected_percentage": round(affected_rows / max(1, len(df)) * 100, 4),
                        "evidence": {
                            "variant_groups": list(conflicts.values())[:10],
                            "total_variant_groups": len(conflicts),
                        },
                        "possible_business_explanations": [
                            "Multiple upstream entry systems or manual data entry with inconsistent casing/spacing."
                        ],
                        "suggested_remediation": f"Standardize '{col}' via trim + canonical case mapping.",
                    }
                )
        return issues

    def detect_entity_conflicts(
        self,
        df: pd.DataFrame,
        entity_col: str,
        attribute_cols: list[str],
    ) -> list[dict[str, Any]]:
        """Detect entity identifiers associated with conflicting attributes (e.g. StockCode -> multiple Descriptions)."""
        if entity_col not in df.columns:
            return []
        issues: list[dict[str, Any]] = []
        valid_attrs = [c for c in attribute_cols if c in df.columns and c != entity_col]
        if not valid_attrs:
            return []

        subset = df[[entity_col] + valid_attrs].dropna(subset=[entity_col])
        if subset.empty:
            return []

        for attr in valid_attrs:
            pair = subset[[entity_col, attr]].dropna()
            if pair.empty:
                continue
            counts = pair.groupby(entity_col, observed=True)[attr].nunique()
            conflicted_ids = counts[counts > 1]
            if not conflicted_ids.empty:
                affected_rows = int(pair[entity_col].isin(conflicted_ids.index).sum())
                examples = []
                for eid in conflicted_ids.index[:5]:
                    vals = pair.loc[pair[entity_col] == eid, attr].unique()[:4].tolist()
                    examples.append({"entity": str(eid), "conflicting_values": [str(v) for v in vals]})
                issues.append(
                    {
                        "issue_type": "conflicting_entity_attributes",
                        "severity": "medium",
                        "columns": [entity_col, attr],
                        "affected_rows": affected_rows,
                        "affected_percentage": round(affected_rows / max(1, len(df)) * 100, 4),
                        "evidence": {
                            "conflicted_entities": int(len(conflicted_ids)),
                            "examples": examples,
                        },
                        "possible_business_explanations": [
                            f"Entity '{entity_col}' changed '{attr}' over time, or master data contains naming drift."
                        ],
                        "suggested_remediation": f"Reconcile canonical '{attr}' per '{entity_col}' or verify slowly changing dimensions.",
                    }
                )
        return issues

    def detect_date_ordering_violations(
        self,
        df: pd.DataFrame,
        date_pairs: list[tuple[str, str]] | None = None,
    ) -> list[dict[str, Any]]:
        """Detect start/end date ordering violations (e.g., end_date < start_date)."""
        issues: list[dict[str, Any]] = []
        pairs = list(date_pairs or [])
        if not pairs:
            dt_cols = [c for c in df.columns if pd.api.types.is_datetime64_any_dtype(df[c])]
            start_hints = [c for c in dt_cols if any(h in str(c).lower() for h in ("start", "created", "order", "begin", "dispatch"))]
            end_hints = [c for c in dt_cols if any(h in str(c).lower() for h in ("end", "closed", "deliver", "shipped", "complete"))]
            for sc in start_hints:
                for ec in end_hints:
                    if sc != ec:
                        pairs.append((sc, ec))

        for start_col, end_col in pairs:
            if start_col not in df.columns or end_col not in df.columns:
                continue
            s_dt = pd.to_datetime(df[start_col], errors="coerce", utc=True)
            e_dt = pd.to_datetime(df[end_col], errors="coerce", utc=True)
            viol = (s_dt.notna() & e_dt.notna() & (e_dt < s_dt)).to_numpy(dtype=bool)
            if viol.any():
                cnt = int(viol.sum())
                issues.append(
                    {
                        "issue_type": "date_ordering_violation",
                        "severity": "high",
                        "columns": [start_col, end_col],
                        "affected_rows": cnt,
                        "affected_percentage": round(cnt / max(1, len(df)) * 100, 4),
                        "evidence": {"rule": f"{end_col} >= {start_col}", "sample_positions": np.flatnonzero(viol)[:10].tolist()},
                        "possible_business_explanations": ["Timezone mismatch, backdated adjustments, or swapped date fields."],
                        "suggested_remediation": f"Inspect rows where '{end_col}' precedes '{start_col}'.",
                    }
                )
        return issues

    def detect_total_reconciliation(
        self,
        df: pd.DataFrame,
        qty_col: str | None = None,
        price_col: str | None = None,
        total_col: str | None = None,
        tolerance: float = 0.02,
    ) -> list[dict[str, Any]]:
        """Verify qty * price ~= total where transaction total column is present."""
        cols_lower = {str(c).lower(): str(c) for c in df.columns}
        q_col = qty_col or next((orig for low, orig in cols_lower.items() if low in {"quantity", "qty", "units"}), None)
        p_col = price_col or next((orig for low, orig in cols_lower.items() if low in {"price", "unit_price", "unit_cost"}), None)
        t_col = total_col or next((orig for low, orig in cols_lower.items() if low in {"total", "total_amount", "line_total", "revenue", "amount"}), None)

        if not (q_col and p_col and t_col):
            return []
        q = pd.to_numeric(df[q_col], errors="coerce")
        p = pd.to_numeric(df[p_col], errors="coerce")
        t = pd.to_numeric(df[t_col], errors="coerce")
        valid = q.notna() & p.notna() & t.notna()
        if not valid.any():
            return []
        diff = (q * p - t).abs()
        mismatch = (valid & (diff > tolerance)).to_numpy(dtype=bool)
        if not mismatch.any():
            return []
        cnt = int(mismatch.sum())
        max_diff = float(diff[mismatch].max())
        return [
            {
                "issue_type": "inconsistent_transaction_totals",
                "severity": "high",
                "columns": [q_col, p_col, t_col],
                "affected_rows": cnt,
                "affected_percentage": round(cnt / max(1, len(df)) * 100, 4),
                "evidence": {
                    "expected_formula": f"{q_col} * {p_col} == {t_col}",
                    "max_discrepancy": round(max_diff, 4),
                    "aggregate_delta": round(float((q[valid] * p[valid] - t[valid]).sum()), 4),
                },
                "possible_business_explanations": ["Tax, shipping, rounding, or line-level discounts included in total."],
                "suggested_remediation": "Check whether discounts or taxes explain the reconciliation delta.",
            }
        ]

    def detect_near_duplicates(self, df: pd.DataFrame, subset: list[str] | None = None) -> list[dict[str, Any]]:
        """Detect exact duplicate rows and normalized-key near-duplicates."""
        issues: list[dict[str, Any]] = []
        exact_dups = int(df.duplicated().sum())
        if exact_dups > 0:
            issues.append(
                {
                    "issue_type": "exact_duplicate_records",
                    "severity": "medium",
                    "columns": list(map(str, df.columns)),
                    "affected_rows": exact_dups,
                    "affected_percentage": round(exact_dups / max(1, len(df)) * 100, 4),
                    "evidence": {"exact_duplicate_rows": exact_dups},
                    "possible_business_explanations": [
                        "Duplicate event ingestion or valid repeated identical line items (e.g., split retail basket lines)."
                    ],
                    "suggested_remediation": "Verify business grain before deduplication; use reversible deduplication preview.",
                }
            )
        if subset and all(c in df.columns for c in subset):
            key_dups = int(df.duplicated(subset=subset, keep=False).sum())
            if key_dups > 0:
                issues.append(
                    {
                        "issue_type": "duplicate_entity_identifiers",
                        "severity": "high",
                        "columns": subset,
                        "affected_rows": key_dups,
                        "affected_percentage": round(key_dups / max(1, len(df)) * 100, 4),
                        "evidence": {"duplicate_key_rows": key_dups},
                        "possible_business_explanations": ["Multiple records sharing primary/entity key columns."],
                        "suggested_remediation": f"Deduplicate or aggregate on {subset}.",
                    }
                )
        return issues

    def check_referential_integrity(
        self,
        child_df: pd.DataFrame,
        parent_df: pd.DataFrame,
        child_col: str,
        parent_col: str,
        child_name: str = "child",
        parent_name: str = "parent",
    ) -> dict[str, Any]:
        """Verify every non-null child_col value exists in parent_df[parent_col]."""
        if child_col not in child_df.columns or parent_col not in parent_df.columns:
            return {"status": "not_evaluable", "reason": "missing_join_columns"}
        child_vals = child_df[child_col].dropna()
        parent_set = set(parent_df[parent_col].dropna().unique())
        orphans = ~child_vals.isin(parent_set)
        orphan_count = int(orphans.sum())
        orphan_pct = round(orphan_count / max(1, len(child_vals)) * 100, 4)
        return {
            "status": "failed" if orphan_count > 0 else "passed",
            "child_table": child_name,
            "parent_table": parent_name,
            "child_column": child_col,
            "parent_column": parent_col,
            "evaluated_rows": len(child_vals),
            "orphan_rows": orphan_count,
            "orphan_percentage": orphan_pct,
            "sample_orphan_keys": [str(v) for v in child_vals[orphans].unique()[:10]],
        }

    def analyze(
        self,
        df: pd.DataFrame,
        *,
        industry: str = "generic",
        entity_checks: list[tuple[str, list[str]]] | None = None,
        date_pairs: list[tuple[str, str]] | None = None,
        unique_key: list[str] | None = None,
        related_datasets: dict[str, pd.DataFrame] | None = None,
        fk_links: list[dict[str, str]] | None = None,
    ) -> dict[str, Any]:
        """Run full consistency & reconciliation diagnostics on a DataFrame."""
        if df.empty:
            raise ValueError("Cannot run consistency analysis on an empty dataset.")

        issues: list[dict[str, Any]] = []
        issues.extend(self.detect_category_inconsistencies(df))
        issues.extend(self.detect_date_ordering_violations(df, date_pairs=date_pairs))
        issues.extend(self.detect_total_reconciliation(df))
        issues.extend(self.detect_near_duplicates(df, subset=unique_key))

        # Industry or caller-provided entity consistency checks
        checks = list(entity_checks or [])
        if not checks:
            if industry == "retail" and "StockCode" in df.columns and "Description" in df.columns:
                checks.append(("StockCode", ["Description"]))
                if "Customer ID" in df.columns and "Country" in df.columns:
                    checks.append(("Customer ID", ["Country"]))
            elif industry == "manufacturing" and "Product ID" in df.columns and "Type" in df.columns:
                checks.append(("Product ID", ["Type"]))

        for ent_col, attrs in checks:
            issues.extend(self.detect_entity_conflicts(df, ent_col, attrs))

        # Manufacturing physical/unit & failure-flag reconciliation
        if industry == "manufacturing":
            failure_cols = [c for c in ("TWF", "HDF", "PWF", "OSF") if c in df.columns]
            if failure_cols and "Machine failure" in df.columns:
                sub_any = df[failure_cols].eq(1).any(axis=1)
                mf = df["Machine failure"].eq(1)
                mismatch = (sub_any & ~mf).to_numpy(dtype=bool)
                if mismatch.any():
                    cnt = int(mismatch.sum())
                    issues.append(
                        {
                            "issue_type": "contradictory_failure_flags",
                            "severity": "high",
                            "columns": failure_cols + ["Machine failure"],
                            "affected_rows": cnt,
                            "affected_percentage": round(cnt / len(df) * 100, 4),
                            "evidence": {"condition": "any(TWF,HDF,PWF,OSF)==1 requires Machine failure==1"},
                            "possible_business_explanations": ["Label synchronization error in telemetry pipeline."],
                            "suggested_remediation": "Reconcile composite failure flag with individual failure modes.",
                        }
                    )

        ref_issues: list[dict[str, Any]] = []
        if related_datasets and fk_links:
            for link in fk_links:
                parent_name = link.get("parent_dataset", "")
                if parent_name in related_datasets:
                    res = self.check_referential_integrity(
                        df,
                        related_datasets[parent_name],
                        link["child_column"],
                        link["parent_column"],
                        child_name="active",
                        parent_name=parent_name,
                    )
                    if res.get("status") == "failed":
                        ref_issues.append(res)

        affected_rows_est = min(len(df), sum(i.get("affected_rows", 0) for i in issues))
        consistency_score = round(max(0.0, 100.0 - (affected_rows_est / max(1, len(df))) * 100.0), 2)

        return {
            "status": "issues_detected" if (issues or ref_issues) else "consistent",
            "consistency_score": consistency_score,
            "summary": {
                "total_rows": len(df),
                "total_issues": len(issues) + len(ref_issues),
                "high_severity_issues": sum(1 for i in issues if i["severity"] == "high"),
                "medium_severity_issues": sum(1 for i in issues if i["severity"] == "medium"),
                "referential_integrity_issues": len(ref_issues),
            },
            "issues": issues,
            "referential_integrity_issues": ref_issues,
            "interpretation": (
                "Consistency checks flag contradictory attributes, naming variants, and reconciliation deltas. "
                "Preview transformations before modifying data; raw datasets remain untouched."
            ),
        }

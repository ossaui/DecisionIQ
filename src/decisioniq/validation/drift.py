"""Compare schema, missingness, and feature distributions between dataset versions."""

from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd
from scipy import stats


def _psi(baseline: np.ndarray, current: np.ndarray, bins: int = 10) -> float | None:
    """Population Stability Index using quantile-based bins from baseline."""
    if len(baseline) < 10 or len(current) < 10:
        return None
    quantiles = np.linspace(0, 1, bins + 1)
    edges = np.unique(np.quantile(baseline, quantiles))
    if len(edges) < 3:
        return 0.0
    edges[0] = -np.inf
    edges[-1] = np.inf
    b_counts, _ = np.histogram(baseline, bins=edges)
    c_counts, _ = np.histogram(current, bins=edges)
    eps = 1e-6
    b_pct = np.maximum(b_counts / len(baseline), eps)
    c_pct = np.maximum(c_counts / len(current), eps)
    return float(np.sum((c_pct - b_pct) * np.log(c_pct / b_pct)))


def _js_divergence(p_counts: np.ndarray, q_counts: np.ndarray) -> float:
    """Jensen-Shannon divergence (base 2, bounded in [0, 1])."""
    p = p_counts / max(1, p_counts.sum())
    q = q_counts / max(1, q_counts.sum())
    m = 0.5 * (p + q)
    eps = 1e-12
    kl_pm = np.sum(np.where(p > 0, p * np.log2((p + eps) / (m + eps)), 0.0))
    kl_qm = np.sum(np.where(q > 0, q * np.log2((q + eps) / (m + eps)), 0.0))
    return float(np.clip(0.5 * (kl_pm + kl_qm), 0.0, 1.0))


def compare_versions(baseline: pd.DataFrame, current: pd.DataFrame) -> dict[str, Any]:
    """Compare schema, missingness, and numerical/categorical drift between two dataset versions.

    Preserves backward-compatible top-level keys (`previous_rows`, `current_rows`,
    `added_columns`, `removed_columns`, `columns`) while adding rich statistical drift metrics.
    """
    if not baseline.columns.is_unique or not current.columns.is_unique:
        raise ValueError("Resolve duplicate column names before comparing versions.")

    def missing_rate(series: pd.Series) -> float | None:
        return float(series.isna().mean() * 100) if len(series) else None

    comparisons: list[dict[str, Any]] = []
    numeric_drift: list[dict[str, Any]] = []
    categorical_drift: list[dict[str, Any]] = []

    for column in baseline.columns.intersection(current.columns, sort=False):
        before, after = baseline[column], current[column]
        previous_rate, current_rate = missing_rate(before), missing_rate(after)
        delta_pp = current_rate - previous_rate if None not in (previous_rate, current_rate) else None
        col_entry: dict[str, Any] = {
            "column": str(column),
            "previous_dtype": str(before.dtype),
            "current_dtype": str(after.dtype),
            "dtype_changed": before.dtype != after.dtype,
            "previous_missing_pct": previous_rate,
            "current_missing_pct": current_rate,
            "missing_delta_pp": delta_pp,
            "drift_severity": "none",
        }

        b_is_num = pd.api.types.is_numeric_dtype(before) and not pd.api.types.is_bool_dtype(before)
        a_is_num = pd.api.types.is_numeric_dtype(after) and not pd.api.types.is_bool_dtype(after)

        if b_is_num and a_is_num:
            b_vals = before.replace([np.inf, -np.inf], np.nan).dropna().to_numpy(dtype=float)
            a_vals = after.replace([np.inf, -np.inf], np.nan).dropna().to_numpy(dtype=float)
            if len(b_vals) >= 5 and len(a_vals) >= 5:
                ks_stat, ks_p = stats.ks_2samp(b_vals, a_vals)
                w_dist = float(stats.wasserstein_distance(b_vals, a_vals))
                psi_val = _psi(b_vals, a_vals)
                b_std = float(np.std(b_vals, ddof=1)) if len(b_vals) > 1 else 0.0
                norm_w = round(w_dist / b_std, 4) if b_std > 0 else None

                severity = "none"
                if psi_val is not None and psi_val >= 0.25:
                    severity = "high"
                elif (psi_val is not None and psi_val >= 0.1) or (ks_stat >= 0.15 and ks_p < 0.01):
                    severity = "moderate"
                elif ks_p < 0.05:
                    severity = "low"

                col_entry["drift_severity"] = severity
                numeric_drift.append(
                    {
                        "column": str(column),
                        "baseline_mean": round(float(np.mean(b_vals)), 6),
                        "current_mean": round(float(np.mean(a_vals)), 6),
                        "baseline_std": round(b_std, 6),
                        "current_std": round(float(np.std(a_vals, ddof=1)) if len(a_vals) > 1 else 0.0, 6),
                        "psi": round(psi_val, 4) if psi_val is not None else None,
                        "ks_statistic": round(float(ks_stat), 4),
                        "ks_p_value": round(float(ks_p), 6),
                        "wasserstein_distance": round(w_dist, 6),
                        "normalized_wasserstein": norm_w,
                        "severity": severity,
                        "rationale": (
                            "KS test detects max CDF shift; PSI measures binned density shift (industry thresholds: <0.1 stable, 0.1-0.25 moderate, >=0.25 high); "
                            "Wasserstein measures earth-mover distance in native units."
                        ),
                        "limitations": "Large sample sizes make KS p-values sensitive to tiny shifts; inspect PSI and normalized Wasserstein alongside p-values.",
                    }
                )
        elif not b_is_num and not a_is_num and len(before.dropna()) >= 5 and len(after.dropna()) >= 5:
            b_vc = before.dropna().astype(str).value_counts()
            a_vc = after.dropna().astype(str).value_counts()
            top_cats = list(dict.fromkeys(list(b_vc.index[:25]) + list(a_vc.index[:25])))
            b_vec = np.array([b_vc.get(k, 0) for k in top_cats], dtype=float)
            a_vec = np.array([a_vc.get(k, 0) for k in top_cats], dtype=float)
            jsd = _js_divergence(b_vec, a_vec)
            eps = 1e-6
            b_p = np.maximum(b_vec / max(1.0, b_vec.sum()), eps)
            a_p = np.maximum(a_vec / max(1.0, a_vec.sum()), eps)
            cat_psi = float(np.sum((a_p - b_p) * np.log(a_p / b_p)))
            unseen_cats = sorted(set(a_vc.index) - set(b_vc.index))[:20]

            severity = "high" if (jsd >= 0.15 or cat_psi >= 0.25) else "moderate" if (jsd >= 0.05 or cat_psi >= 0.1) else "none"
            col_entry["drift_severity"] = severity
            categorical_drift.append(
                {
                    "column": str(column),
                    "js_divergence": round(jsd, 4),
                    "psi": round(cat_psi, 4),
                    "new_categories": unseen_cats,
                    "new_category_count": len(set(a_vc.index) - set(b_vc.index)),
                    "severity": severity,
                    "rationale": "Jensen-Shannon divergence (bounded [0, 1]) and categorical PSI measure proportion shifts across top categories.",
                    "limitations": "Evaluated across top 25 baseline/current categories; long-tail unseen labels are counted separately.",
                }
            )

        comparisons.append(col_entry)

    added = current.columns.difference(baseline.columns, sort=False).tolist()
    removed = baseline.columns.difference(current.columns, sort=False).tolist()
    high_drift = sum(1 for c in comparisons if c["drift_severity"] == "high")
    mod_drift = sum(1 for c in comparisons if c["drift_severity"] == "moderate")

    return {
        "previous_rows": len(baseline),
        "current_rows": len(current),
        "added_columns": added,
        "removed_columns": removed,
        "schema_drifted": bool(added or removed or any(c["dtype_changed"] for c in comparisons)),
        "drift_summary": {
            "columns_compared": len(comparisons),
            "high_drift_columns": high_drift,
            "moderate_drift_columns": mod_drift,
            "overall_status": "high_drift" if high_drift > 0 else "moderate_drift" if mod_drift > 0 else "stable",
        },
        "columns": comparisons,
        "numeric_drift": numeric_drift,
        "categorical_drift": categorical_drift,
    }


def evaluate_prediction_drift(
    baseline_preds: np.ndarray | pd.Series,
    current_preds: np.ndarray | pd.Series,
    baseline_targets: np.ndarray | pd.Series | None = None,
    current_targets: np.ndarray | pd.Series | None = None,
) -> dict[str, Any]:
    """Measure prediction distribution drift and optional ground-truth performance drift."""
    b_p = pd.Series(baseline_preds).dropna()
    c_p = pd.Series(current_preds).dropna()
    if len(b_p) < 5 or len(c_p) < 5:
        return {"status": "insufficient_data"}

    result: dict[str, Any] = {"status": "evaluated", "baseline_count": len(b_p), "current_count": len(c_p)}
    if pd.api.types.is_numeric_dtype(b_p) and pd.api.types.is_numeric_dtype(c_p):
        b_arr = b_p.to_numpy(dtype=float)
        c_arr = c_p.to_numpy(dtype=float)
        ks_stat, ks_p = stats.ks_2samp(b_arr, c_arr)
        result["prediction_drift"] = {
            "psi": _psi(b_arr, c_arr),
            "ks_statistic": round(float(ks_stat), 4),
            "ks_p_value": round(float(ks_p), 6),
            "wasserstein_distance": round(float(stats.wasserstein_distance(b_arr, c_arr)), 6),
        }
    else:
        b_vc = b_p.astype(str).value_counts()
        c_vc = c_p.astype(str).value_counts()
        cats = list(dict.fromkeys(list(b_vc.index) + list(c_vc.index)))
        result["prediction_drift"] = {
            "js_divergence": round(_js_divergence(np.array([b_vc.get(k, 0) for k in cats]), np.array([c_vc.get(k, 0) for k in cats])), 4)
        }

    if baseline_targets is not None and current_targets is not None:
        bt = pd.Series(baseline_targets).dropna()
        ct = pd.Series(current_targets).dropna()
        if len(bt) == len(b_p) and len(ct) == len(c_p):
            if pd.api.types.is_numeric_dtype(bt) and pd.api.types.is_numeric_dtype(b_p) and bt.nunique() > 10:
                b_mae = float(np.mean(np.abs(bt.to_numpy(float) - b_p.to_numpy(float))))
                c_mae = float(np.mean(np.abs(ct.to_numpy(float) - c_p.to_numpy(float))))
                result["performance_drift"] = {"metric": "mae", "baseline": round(b_mae, 4), "current": round(c_mae, 4), "delta": round(c_mae - b_mae, 4)}
            else:
                b_acc = float((bt.astype(str).values == b_p.astype(str).values).mean())
                c_acc = float((ct.astype(str).values == c_p.astype(str).values).mean())
                result["performance_drift"] = {"metric": "accuracy", "baseline": round(b_acc, 4), "current": round(c_acc, 4), "delta": round(c_acc - b_acc, 4)}
    return result

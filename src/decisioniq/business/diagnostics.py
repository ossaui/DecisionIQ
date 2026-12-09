"""Diagnostic and root-cause intelligence distinguishing facts, associations, and explanations."""

from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd


class DiagnosticEngine:
    """Decompose metric variations across segments, periods, correlations, anomalies, and data quality."""

    def diagnose(
        self,
        df: pd.DataFrame,
        *,
        metric_column: str,
        dimension_column: str | None = None,
        date_column: str | None = None,
    ) -> dict[str, Any]:
        if df.empty or metric_column not in df.columns:
            return {"status": "not_applicable", "reason": f"Metric column '{metric_column}' unavailable."}

        metric = pd.to_numeric(df[metric_column], errors="coerce")
        valid_mask = metric.notna() & np.isfinite(metric)
        if valid_mask.sum() < 10:
            return {"status": "insufficient_data", "metric_column": metric_column}

        work = df.loc[valid_mask].copy()
        work["_metric"] = metric.loc[valid_mask]
        global_mean = float(work["_metric"].mean())
        global_sum = float(work["_metric"].sum())

        findings: list[dict[str, Any]] = [
            {
                "epistemic_level": "observed_fact",
                "title": f"Baseline '{metric_column}' profile",
                "detail": f"Across {len(work):,} valid records, mean={global_mean:,.4f}, sum={global_sum:,.2f}, median={float(work['_metric'].median()):,.4f}.",
            }
        ]

        # Segment contribution & variance decomposition
        chosen_dim = dimension_column
        if not chosen_dim:
            cand_dims = [
                c for c in work.columns
                if c not in {metric_column, "_metric"} and 2 <= work[c].nunique(dropna=True) <= 20
            ]
            chosen_dim = str(cand_dims[0]) if cand_dims else None

        segment_drivers: list[dict[str, Any]] = []
        if chosen_dim and chosen_dim in work.columns:
            grp = work.groupby(chosen_dim, observed=True)["_metric"].agg(["count", "mean", "sum"]).reset_index()
            grp["delta_vs_global_mean"] = grp["mean"] - global_mean
            grp["contribution_to_deviation"] = grp["count"] * grp["delta_vs_global_mean"]
            grp["share_of_total_pct"] = (grp["sum"] / global_sum * 100) if global_sum != 0 else 0.0
            grp = grp.sort_values("contribution_to_deviation", key=lambda s: s.abs(), ascending=False)

            for _, row in grp.head(10).iterrows():
                segment_drivers.append(
                    {
                        "segment": str(row[chosen_dim]),
                        "count": int(row["count"]),
                        "mean": round(float(row["mean"]), 4),
                        "sum": round(float(row["sum"]), 2),
                        "delta_vs_global_mean": round(float(row["delta_vs_global_mean"]), 4),
                        "share_of_total_pct": round(float(row["share_of_total_pct"]), 2),
                    }
                )
            if segment_drivers:
                top_seg = segment_drivers[0]
                findings.append(
                    {
                        "epistemic_level": "statistical_association",
                        "title": f"Largest segment divergence in '{chosen_dim}'",
                        "detail": (
                            f"Segment '{top_seg['segment']}' (n={top_seg['count']:,}) averages {top_seg['mean']:,.4f}, "
                            f"a {top_seg['delta_vs_global_mean']:+,.4f} deviation from the overall mean."
                        ),
                    }
                )

        # Period-over-period decomposition if date_column available
        period_drivers: list[dict[str, Any]] = []
        if date_column and date_column in work.columns:
            dt = pd.to_datetime(work[date_column], errors="coerce", utc=True)
            dt_valid = work.loc[dt.notna()].copy()
            if len(dt_valid) >= 20:
                dt_valid["_period"] = dt.loc[dt.notna()].dt.to_period("M").astype(str)
                p_grp = dt_valid.groupby("_period")["_metric"].agg(["count", "mean", "sum"]).sort_index()
                p_grp["prev_sum"] = p_grp["sum"].shift(1)
                p_grp["delta_sum"] = p_grp["sum"] - p_grp["prev_sum"]
                for period, row in p_grp.tail(12).iterrows():
                    period_drivers.append(
                        {
                            "period": str(period),
                            "count": int(row["count"]),
                            "mean": round(float(row["mean"]), 4),
                            "sum": round(float(row["sum"]), 2),
                            "mom_delta_sum": round(float(row["delta_sum"]), 2) if pd.notna(row["delta_sum"]) else None,
                        }
                    )

        # Numeric correlation driver ranking
        num_drivers: list[dict[str, Any]] = []
        num_cols = [c for c in work.select_dtypes(include=["integer", "floating"]).columns if c not in {metric_column, "_metric"}]
        for col in num_cols[:15]:
            s_col = pd.to_numeric(work[col], errors="coerce")
            pair_ok = s_col.notna() & np.isfinite(s_col)
            if pair_ok.sum() >= 15 and s_col.loc[pair_ok].nunique() > 1:
                corr = float(work.loc[pair_ok, "_metric"].corr(s_col.loc[pair_ok]))
                if np.isfinite(corr):
                    num_drivers.append({"feature": str(col), "pearson_r": round(corr, 4), "abs_r": round(abs(corr), 4)})
        num_drivers.sort(key=lambda d: d["abs_r"], reverse=True)

        if num_drivers:
            top_num = num_drivers[0]
            findings.append(
                {
                    "epistemic_level": "potential_explanation",
                    "title": f"Strongest numeric co-movement: '{top_num['feature']}'",
                    "detail": (
                        f"'{top_num['feature']}' correlates with '{metric_column}' at r={top_num['pearson_r']:+.3f}. "
                        "This is an observational association, not validated causation."
                    ),
                }
            )

        # Data quality impact note
        missing_rate = round(float((~valid_mask).mean() * 100), 2)
        if missing_rate > 0:
            findings.append(
                {
                    "epistemic_level": "observed_fact",
                    "title": "Data-quality coverage impact",
                    "detail": f"{missing_rate}% of rows had missing/non-finite '{metric_column}' and were excluded from metric aggregation.",
                }
            )

        return {
            "status": "completed",
            "metric_column": metric_column,
            "dimension_column": chosen_dim,
            "baseline": {"valid_rows": len(work), "mean": round(global_mean, 4), "sum": round(global_sum, 2)},
            "segment_drivers": segment_drivers,
            "period_drivers": period_drivers,
            "numeric_drivers": num_drivers[:10],
            "findings": findings,
            "causal_disclaimer": (
                "Diagnostic decompositions identify statistical drivers and segment contributions. "
                "Do not interpret correlations or segment differences as proven causal effects without controlled experimentation."
            ),
        }

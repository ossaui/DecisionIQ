"""Advanced temporal intelligence: trend, seasonality, rolling stats, PoP, change points, and forecasting readiness."""

from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd
from scipy import stats

from decisioniq.profiling.temporal import TemporalProfiler


class TemporalIntelligenceEngine:
    """Perform time-series diagnostics and evaluate forecasting readiness without fabricating results."""

    def analyze(
        self,
        df: pd.DataFrame,
        *,
        date_column: str | None = None,
        value_column: str | None = None,
        freq: str = "D",
    ) -> dict[str, Any]:
        if df.empty:
            raise ValueError("Cannot analyze temporal patterns on an empty dataset.")

        base_temporal = TemporalProfiler(
            {"date_columns": [date_column] if date_column else []}
        ).profile(df)

        # Auto-detect date column if not supplied
        chosen_date = date_column
        if not chosen_date:
            detected = base_temporal.get("date_columns", [])
            if detected:
                chosen_date = detected[0]
            else:
                # Try object columns with date-like names
                for col in df.columns:
                    if any(h in str(col).lower() for h in ("date", "time", "timestamp")):
                        parsed = pd.to_datetime(df[col].head(200), errors="coerce", utc=True)
                        if parsed.notna().mean() >= 0.8:
                            chosen_date = str(col)
                            break

        if not chosen_date or chosen_date not in df.columns:
            return {
                "status": "not_applicable",
                "reason": "No suitable datetime column detected in dataset.",
                "base_temporal": base_temporal,
                "forecasting_readiness": {
                    "ready": False,
                    "status": "not_applicable",
                    "reasons": ["Dataset lacks a valid datetime/timestamp index column."],
                },
            }

        dt_series = pd.to_datetime(df[chosen_date], errors="coerce", utc=True)
        valid_mask = dt_series.notna()
        if valid_mask.sum() < 10:
            return {
                "status": "insufficient_data",
                "date_column": chosen_date,
                "reason": "Fewer than 10 valid timestamps.",
                "base_temporal": base_temporal,
                "forecasting_readiness": {"ready": False, "status": "insufficient_data", "reasons": ["<10 timestamps"]},
            }

        # Pick numeric target/measure column or aggregate record count
        chosen_val = value_column
        if not chosen_val:
            num_cols = [c for c in df.select_dtypes(include=["integer", "floating"]).columns if df[c].nunique(dropna=True) > 2]
            preferred = [c for c in num_cols if any(h in str(c).lower() for h in ("price", "amount", "revenue", "sales", "quantity", "balance", "torque", "wear"))]
            chosen_val = str(preferred[0]) if preferred else (str(num_cols[0]) if num_cols else None)

        work = pd.DataFrame({"_dt": dt_series[valid_mask]})
        if chosen_val and chosen_val in df.columns:
            work["_val"] = pd.to_numeric(df.loc[valid_mask, chosen_val], errors="coerce")
            work = work.dropna(subset=["_val"])
            metric_label = f"sum({chosen_val})"
            agg_mode = "sum"
        else:
            work["_val"] = 1.0
            metric_label = "record_count"
            agg_mode = "count"

        work = work.sort_values("_dt")
        ts_daily = work.set_index("_dt")["_val"].resample(freq).sum()
        # Only fill zeros if counting or sales series; keep count of zero/empty periods
        observed_periods = int((ts_daily != 0).sum())
        total_periods = len(ts_daily)

        if total_periods < 14:
            # Try monthly or hourly if span is tiny or huge
            span_hours = (work["_dt"].max() - work["_dt"].min()).total_seconds() / 3600.0
            if span_hours < 240:
                ts_daily = work.set_index("_dt")["_val"].resample("h").sum()
                freq = "h"
                total_periods = len(ts_daily)

        if total_periods < 8:
            return {
                "status": "insufficient_data",
                "date_column": chosen_date,
                "value_column": chosen_val,
                "metric_label": metric_label,
                "total_periods": total_periods,
                "base_temporal": base_temporal,
                "forecasting_readiness": {
                    "ready": False,
                    "status": "insufficient_data",
                    "reasons": [f"Only {total_periods} resampled periods available (minimum 14 required)."],
                },
            }

        vals = ts_daily.to_numpy(dtype=float)
        idx_x = np.arange(len(vals), dtype=float)
        slope, intercept, r_val, p_val, _ = stats.linregress(idx_x, vals)
        trend_direction = (
            "increasing" if (p_val < 0.05 and slope > 0)
            else "decreasing" if (p_val < 0.05 and slope < 0)
            else "flat_or_uncertain"
        )

        # Autocorrelation for weekly seasonality (lag=7 for daily)
        lag = 7 if freq == "D" and len(vals) >= 21 else (24 if freq == "h" and len(vals) >= 72 else 1)
        seasonality_acf = None
        if len(vals) > lag + 3 and np.std(vals) > 0:
            v1 = vals[:-lag] - np.mean(vals[:-lag])
            v2 = vals[lag:] - np.mean(vals[lag:])
            denom = np.sqrt(np.sum(v1 ** 2) * np.sum(v2 ** 2))
            if denom > 0:
                seasonality_acf = round(float(np.sum(v1 * v2) / denom), 4)

        # Rolling statistics (window=7)
        w = min(7, max(2, len(vals) // 4))
        rolling_mean = ts_daily.rolling(window=w, min_periods=1).mean()
        rolling_std = ts_daily.rolling(window=w, min_periods=1).std().fillna(0.0)

        # Temporal anomalies (|val - rolling_mean| > 3 * rolling_std)
        dev = (ts_daily - rolling_mean).abs()
        thresh = 3.0 * rolling_std.replace(0, np.nan)
        anom_mask = (dev > thresh).fillna(False)
        temporal_anomalies = [
            {
                "timestamp": ts.isoformat(),
                "observed_value": round(float(ts_daily.loc[ts]), 4),
                "rolling_mean": round(float(rolling_mean.loc[ts]), 4),
            }
            for ts in ts_daily.index[anom_mask][:25]
        ]

        # Change-point detection via cumulative sum of deviations from mean
        centered = vals - np.mean(vals)
        cusum = np.cumsum(centered)
        cp_idx = int(np.argmax(np.abs(cusum)))
        change_point = {
            "timestamp": ts_daily.index[cp_idx].isoformat(),
            "before_mean": round(float(np.mean(vals[: max(1, cp_idx)])), 4),
            "after_mean": round(float(np.mean(vals[cp_idx:])), 4),
            "cusum_peak": round(float(np.max(np.abs(cusum))), 4),
        }

        # Period-over-period (first half vs second half + last period vs prior period)
        mid = len(vals) // 2
        first_half = float(np.mean(vals[:mid]))
        second_half = float(np.mean(vals[mid:]))
        half_change_pct = round(((second_half - first_half) / abs(first_half)) * 100, 2) if first_half != 0 else None

        # Monthly aggregation series for clean UI charting
        monthly_series = work.set_index("_dt")["_val"].resample("ME").sum()
        series_points = [
            {
                "timestamp": ts.strftime("%Y-%m-%d"),
                "value": round(float(val), 4),
                "rolling_mean": round(float(rolling_mean.loc[ts]), 4),
            }
            for ts, val in list(ts_daily.items())[-180:]
        ]

        missing_period_pct = round((1.0 - observed_periods / max(1, total_periods)) * 100, 2)
        ready = total_periods >= 28 and missing_period_pct <= 50.0
        readiness_reasons = []
        if total_periods < 28:
            readiness_reasons.append(f"Only {total_periods} periods available; >= 28 recommended for reliable backtesting.")
        if missing_period_pct > 50.0:
            readiness_reasons.append(f"{missing_period_pct}% of calendar periods have zero/missing observations.")
        if not readiness_reasons:
            readiness_reasons.append(f"{total_periods} {freq}-frequency periods available with {100 - missing_period_pct:.1f}% coverage.")

        return {
            "status": "completed",
            "date_column": chosen_date,
            "value_column": chosen_val,
            "metric_label": metric_label,
            "aggregation": agg_mode,
            "frequency": freq,
            "total_periods": total_periods,
            "observed_periods": observed_periods,
            "missing_period_pct": missing_period_pct,
            "trend": {
                "direction": trend_direction,
                "slope_per_period": round(float(slope), 6),
                "r_squared": round(float(r_val ** 2), 4),
                "p_value": round(float(p_val), 6),
            },
            "seasonality": {
                "lag": lag,
                "autocorrelation": seasonality_acf,
                "detected": bool(seasonality_acf is not None and abs(seasonality_acf) >= 0.3),
            },
            "period_comparison": {
                "first_half_mean": round(first_half, 4),
                "second_half_mean": round(second_half, 4),
                "half_over_half_pct": half_change_pct,
            },
            "change_point": change_point,
            "temporal_anomalies": temporal_anomalies,
            "series": series_points,
            "monthly_totals": [
                {"month": ts.strftime("%Y-%m"), "value": round(float(v), 2)}
                for ts, v in monthly_series.items()
            ],
            "forecasting_readiness": {
                "ready": ready,
                "status": "ready" if ready else "limited",
                "reasons": readiness_reasons,
            },
            "base_temporal": base_temporal,
        }

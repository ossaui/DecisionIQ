"""Time-series forecasting engine with seasonal baselines, statistical models, ML lags, and backtesting."""

from __future__ import annotations

import warnings
from typing import Any

import numpy as np
import pandas as pd
from sklearn.linear_model import Ridge
from statsmodels.tsa.holtwinters import ExponentialSmoothing
from statsmodels.tsa.statespace.sarimax import SARIMAX


class ForecastingEngine:
    """Forecast future periods with strictly causal backtesting and prediction intervals."""

    def __init__(self, random_seed: int = 42):
        self.random_seed = random_seed

    @staticmethod
    def _metrics(actual: np.ndarray, pred: np.ndarray) -> dict[str, float | None]:
        mae = float(np.mean(np.abs(actual - pred)))
        rmse = float(np.sqrt(np.mean((actual - pred) ** 2)))
        denom = np.abs(actual) + np.abs(pred)
        smape = float(np.mean(np.where(denom > 0, 200.0 * np.abs(actual - pred) / denom, 0.0)))
        return {"mae": round(mae, 4), "rmse": round(rmse, 4), "smape_pct": round(smape, 2)}

    def forecast(
        self,
        df: pd.DataFrame,
        *,
        date_column: str,
        value_column: str | None = None,
        freq: str = "D",
        horizon: int = 14,
    ) -> dict[str, Any]:
        if df.empty or date_column not in df.columns:
            return {"status": "not_applicable", "reason": "Missing or invalid date column."}

        dt = pd.to_datetime(df[date_column], errors="coerce", utc=True)
        valid = dt.notna()
        if valid.sum() < 20:
            return {"status": "insufficient_data", "reason": "Fewer than 20 valid timestamps."}

        work = pd.DataFrame({"_dt": dt[valid]})
        if value_column and value_column in df.columns:
            work["_val"] = pd.to_numeric(df.loc[valid, value_column], errors="coerce")
            work = work.dropna(subset=["_val"])
            target_label = f"sum({value_column})"
        else:
            work["_val"] = 1.0
            target_label = "record_count"

        ts = work.set_index("_dt")["_val"].resample(freq).sum().sort_index()
        if len(ts) < 21:
            return {
                "status": "insufficient_data",
                "reason": f"Only {len(ts)} resampled periods at '{freq}' frequency (minimum 21 required for backtest + forecast).",
            }

        horizon = max(3, min(int(horizon), max(3, len(ts) // 3)))
        train = ts.iloc[:-horizon]
        test = ts.iloc[-horizon:]
        season_len = 7 if freq == "D" else (12 if freq in {"M", "ME"} else 1)

        candidates: list[dict[str, Any]] = []
        preds_by_model: dict[str, np.ndarray] = {}

        # 1. Seasonal Naive Baseline
        s_period = season_len if len(train) >= season_len else 1
        naive_bt = np.array([train.iloc[-s_period + (i % s_period)] for i in range(len(test))], dtype=float)
        preds_by_model["Seasonal Naive"] = naive_bt
        candidates.append({"model_name": "Seasonal Naive", "backtest_metrics": self._metrics(test.to_numpy(float), naive_bt)})

        # 2. Exponential Smoothing (Holt-Winters / Holt)
        try:
            with warnings.catch_warnings():
                warnings.simplefilter("ignore")
                use_seasonal = season_len > 1 and len(train) >= 2 * season_len
                es = ExponentialSmoothing(
                    train.to_numpy(float),
                    trend="add",
                    seasonal="add" if use_seasonal else None,
                    seasonal_periods=season_len if use_seasonal else None,
                ).fit(optimized=True)
                es_bt = es.forecast(len(test))
            preds_by_model["Exponential Smoothing"] = np.asarray(es_bt, dtype=float)
            candidates.append({"model_name": "Exponential Smoothing", "backtest_metrics": self._metrics(test.to_numpy(float), es_bt)})
        except Exception:
            pass

        # 3. ARIMA (1,1,1)
        try:
            with warnings.catch_warnings():
                warnings.simplefilter("ignore")
                sar = SARIMAX(train.to_numpy(float), order=(1, 1, 1), enforce_stationarity=False, enforce_invertibility=False).fit(disp=False)
                sar_bt = sar.forecast(steps=len(test))
            preds_by_model["ARIMA(1,1,1)"] = np.asarray(sar_bt, dtype=float)
            candidates.append({"model_name": "ARIMA(1,1,1)", "backtest_metrics": self._metrics(test.to_numpy(float), sar_bt)})
        except Exception:
            pass

        # 4. Causal Lag Ridge Regression
        lags = min(7, max(2, len(train) // 4))
        try:
            vals_tr = train.to_numpy(dtype=float)
            X_lag, y_lag = [], []
            for i in range(lags, len(vals_tr)):
                X_lag.append(vals_tr[i - lags : i])
                y_lag.append(vals_tr[i])
            if len(X_lag) >= 8:
                reg = Ridge(alpha=1.0).fit(np.array(X_lag), np.array(y_lag))
                buf = list(vals_tr[-lags:])
                lag_bt = []
                for _ in range(len(test)):
                    nxt = float(reg.predict([buf[-lags:]])[0])
                    lag_bt.append(nxt)
                    buf.append(nxt)
                lag_bt_arr = np.array(lag_bt, dtype=float)
                preds_by_model["ML Lag Ridge"] = lag_bt_arr
                candidates.append({"model_name": "ML Lag Ridge", "backtest_metrics": self._metrics(test.to_numpy(float), lag_bt_arr)})
        except Exception:
            pass

        candidates.sort(key=lambda c: c["backtest_metrics"]["rmse"])
        best_model = candidates[0]["model_name"]

        # Fit best model on full series to generate future forecast + prediction intervals from backtest residual std
        best_bt_resid = test.to_numpy(float) - preds_by_model[best_model]
        resid_std = float(np.std(best_bt_resid, ddof=1)) if len(best_bt_resid) > 1 else float(np.std(ts.to_numpy(float)))
        full_vals = ts.to_numpy(float)

        if best_model == "Exponential Smoothing":
            with warnings.catch_warnings():
                warnings.simplefilter("ignore")
                use_seasonal = season_len > 1 and len(full_vals) >= 2 * season_len
                fit_full = ExponentialSmoothing(
                    full_vals, trend="add", seasonal="add" if use_seasonal else None, seasonal_periods=season_len if use_seasonal else None
                ).fit(optimized=True)
                future_vals = np.asarray(fit_full.forecast(horizon), dtype=float)
        elif best_model == "ARIMA(1,1,1)":
            with warnings.catch_warnings():
                warnings.simplefilter("ignore")
                fit_full = SARIMAX(full_vals, order=(1, 1, 1), enforce_stationarity=False, enforce_invertibility=False).fit(disp=False)
                future_vals = np.asarray(fit_full.forecast(steps=horizon), dtype=float)
        elif best_model == "ML Lag Ridge":
            X_lag, y_lag = [], []
            for i in range(lags, len(full_vals)):
                X_lag.append(full_vals[i - lags : i])
                y_lag.append(full_vals[i])
            reg = Ridge(alpha=1.0).fit(np.array(X_lag), np.array(y_lag))
            buf = list(full_vals[-lags:])
            future_list = []
            for _ in range(horizon):
                nxt = float(reg.predict([buf[-lags:]])[0])
                future_list.append(nxt)
                buf.append(nxt)
            future_vals = np.array(future_list, dtype=float)
        else:
            future_vals = np.array([full_vals[-s_period + (i % s_period)] for i in range(horizon)], dtype=float)

        last_ts = ts.index[-1]
        future_index = pd.date_range(start=last_ts, periods=horizon + 1, freq=freq)[1:]
        forecast_points = []
        for step_i, (fts, fval) in enumerate(zip(future_index, future_vals), start=1):
            spread = resid_std * np.sqrt(step_i)
            forecast_points.append(
                {
                    "timestamp": fts.strftime("%Y-%m-%d"),
                    "forecast": round(float(fval), 4),
                    "lower_80": round(float(fval - 1.2816 * spread), 4),
                    "upper_80": round(float(fval + 1.2816 * spread), 4),
                    "lower_95": round(float(fval - 1.96 * spread), 4),
                    "upper_95": round(float(fval + 1.96 * spread), 4),
                }
            )

        history_tail = [
            {"timestamp": idx.strftime("%Y-%m-%d"), "actual": round(float(v), 4)}
            for idx, v in list(ts.items())[-90:]
        ]
        backtest_series = [
            {"timestamp": idx.strftime("%Y-%m-%d"), "actual": round(float(act), 4), "predicted": round(float(prd), 4)}
            for idx, act, prd in zip(test.index, test.to_numpy(float), preds_by_model[best_model])
        ]

        return {
            "status": "completed",
            "date_column": date_column,
            "value_column": value_column,
            "target_label": target_label,
            "frequency": freq,
            "horizon": horizon,
            "best_model": best_model,
            "models": candidates,
            "history": history_tail,
            "backtest": backtest_series,
            "forecast": forecast_points,
            "limitations": "Forecast intervals grow with horizon sqrt(h) from empirical backtest residuals; structural shocks are not predictable from history alone.",
        }

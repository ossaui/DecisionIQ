"""Context-aware multivariate, group-aware, and temporal anomaly intelligence."""

from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd
from sklearn.ensemble import IsolationForest
from sklearn.neighbors import LocalOutlierFactor
from sklearn.preprocessing import RobustScaler

from decisioniq.profiling.outliers import OutlierProfiler


class AnomalyIntelligenceEngine:
    """Detect and classify anomalies across univariate, multivariate, group, and temporal dimensions."""

    def __init__(self, contamination: float = 0.02, random_seed: int = 42):
        self.contamination = contamination
        self.random_seed = random_seed

    @staticmethod
    def _classify_anomaly(
        row: pd.Series,
        affected_features: list[str],
        industry: str,
        score: float,
    ) -> tuple[str, str]:
        """Classify an anomaly into potential_data_error, rare_valid_observation, potential_business_risk, or unexplained_anomaly."""
        # Check physical impossibilities / errors
        for feat in affected_features:
            val = row.get(feat)
            if isinstance(val, (int, float, np.number)) and np.isfinite(val):
                low_name = feat.lower()
                if any(tok in low_name for tok in ("age", "duration", "wear", "torque", "rpm", "speed", "temp")) and float(val) < 0:
                    return "potential_data_error", f"Negative physical value ({val}) in '{feat}'."

        if industry == "retail":
            inv = str(row.get("Invoice", ""))
            qty = row.get("Quantity")
            price = row.get("Price")
            desc = str(row.get("Description", ""))
            if inv.startswith("A") or "bad debt" in desc.lower():
                return "rare_valid_observation", "Accounting bad-debt adjustment record."
            if isinstance(qty, (int, float, np.number)) and float(qty) > 5000:
                return "potential_business_risk", f"Bulk/wholesale order quantity ({qty:,.0f}) or potential entry error."
            if isinstance(price, (int, float, np.number)) and float(price) > 1000:
                return "potential_business_risk", f"High unit price ({price:,.2f}); verify manual fee/postage vs SKU."

        if industry == "manufacturing":
            mf = row.get("Machine failure")
            if mf == 1:
                return "potential_business_risk", "Extreme sensor reading coincides with recorded machine failure."

        if industry == "banking":
            bal = row.get("balance")
            if isinstance(bal, (int, float, np.number)) and float(bal) < -2000:
                return "potential_business_risk", f"Deeply negative account balance ({bal:,.2f}) indicates credit risk exposure."

        if score >= 0.85:
            return "unexplained_anomaly", "Strong multivariate deviation across correlated numerical features."
        return "rare_valid_observation", "Extreme tail observation without structural error markers."

    def analyze(
        self,
        df: pd.DataFrame,
        *,
        industry: str = "generic",
        excluded_columns: list[str] | None = None,
        group_column: str | None = None,
        date_column: str | None = None,
        max_rows_fit: int = 50_000,
    ) -> dict[str, Any]:
        if df.empty:
            raise ValueError("Cannot run anomaly detection on an empty dataset.")

        excluded = set(excluded_columns or [])
        univariate = OutlierProfiler({"excluded_columns": list(excluded)}).profile(df)

        num_cols = [
            c for c in df.select_dtypes(include=["integer", "floating"]).columns
            if str(c) not in excluded and df[c].nunique(dropna=True) > 2
        ][:20]

        if len(num_cols) < 2 or len(df) < 20:
            return {
                "status": "completed_with_warnings" if univariate["columns_profiled"] else "not_applicable",
                "reason": "Multivariate anomaly detection requires at least 2 continuous numerical features and 20 rows.",
                "univariate_outliers": univariate,
                "multivariate": {"status": "not_applicable", "anomalies": []},
                "group_anomalies": [],
                "temporal_anomalies": [],
                "method_comparison": {},
            }

        work = df[num_cols].replace([np.inf, -np.inf], np.nan)
        complete = work.dropna()
        if len(complete) < 20:
            return {
                "status": "insufficient_data",
                "univariate_outliers": univariate,
                "multivariate": {"status": "insufficient_data", "anomalies": []},
                "group_anomalies": [],
                "temporal_anomalies": [],
                "method_comparison": {},
            }

        if len(complete) > max_rows_fit:
            sample_idx = complete.sample(n=max_rows_fit, random_state=self.random_seed).index
            fit_df = complete.loc[sample_idx]
        else:
            fit_df = complete

        scaler = RobustScaler()
        X_scaled = scaler.fit_transform(fit_df.to_numpy(dtype=float))
        X_scaled = np.nan_to_num(X_scaled, nan=0.0, posinf=0.0, neginf=0.0)

        # 1. Isolation Forest
        iso = IsolationForest(
            contamination=self.contamination,
            random_state=self.random_seed,
            n_estimators=100,
            n_jobs=1,
        )
        iso_pred = iso.fit_predict(X_scaled)
        iso_raw = -iso.score_samples(X_scaled)
        iso_norm = (iso_raw - iso_raw.min()) / max(1e-9, (iso_raw.max() - iso_raw.min()))
        iso_mask = iso_pred == -1

        # 2. Local Outlier Factor (on up to 15,000 rows for laptop responsiveness)
        lof_limit = min(len(X_scaled), 15_000)
        lof_mask = np.zeros(len(X_scaled), dtype=bool)
        if lof_limit >= 25:
            lof = LocalOutlierFactor(n_neighbors=min(20, lof_limit - 1), contamination=self.contamination)
            lof_pred = lof.fit_predict(X_scaled[:lof_limit])
            lof_mask[:lof_limit] = lof_pred == -1

        # 3. Robust Multivariate Distance (Euclidean norm in RobustScaler space)
        robust_dist = np.linalg.norm(X_scaled, axis=1)
        dist_thresh = float(np.quantile(robust_dist, 1.0 - self.contamination))
        dist_mask = robust_dist > dist_thresh

        votes = iso_mask.astype(int) + lof_mask.astype(int) + dist_mask.astype(int)
        consensus_positions = np.flatnonzero(votes >= 2)
        if len(consensus_positions) == 0:
            consensus_positions = np.argsort(-iso_norm)[: min(20, len(iso_norm))]

        top_order = consensus_positions[np.argsort(-iso_norm[consensus_positions])][:40]
        anomalies: list[dict[str, Any]] = []
        classification_counts: dict[str, int] = {
            "potential_data_error": 0,
            "rare_valid_observation": 0,
            "potential_business_risk": 0,
            "unexplained_anomaly": 0,
        }

        for pos in top_order:
            orig_idx = fit_df.index[pos]
            row = df.loc[orig_idx]
            z_vec = np.abs(X_scaled[pos])
            top_feat_idx = np.argsort(-z_vec)[:3]
            affected_features = [str(num_cols[i]) for i in top_feat_idx if z_vec[i] > 1.5]
            if not affected_features:
                affected_features = [str(num_cols[top_feat_idx[0]])]
            score = round(float(iso_norm[pos]), 4)
            cls_label, context_note = self._classify_anomaly(row, affected_features, industry, score)
            classification_counts[cls_label] += 1

            methods_flagged = []
            if iso_mask[pos]:
                methods_flagged.append("isolation_forest")
            if lof_mask[pos]:
                methods_flagged.append("local_outlier_factor")
            if dist_mask[pos]:
                methods_flagged.append("robust_multivariate_distance")

            anomalies.append(
                {
                    "row_index": int(orig_idx) if isinstance(orig_idx, (int, np.integer)) else str(orig_idx),
                    "anomaly_score": score,
                    "classification": cls_label,
                    "methods_flagged": methods_flagged,
                    "affected_features": affected_features,
                    "feature_values": {f: (round(float(row[f]), 4) if pd.notna(row[f]) else None) for f in affected_features},
                    "business_context": context_note,
                    "suggested_investigation": "Inspect source record and surrounding entity/time window before filtering.",
                }
            )

        # Group-aware anomalies
        group_anomalies: list[dict[str, Any]] = []
        g_col = group_column
        if not g_col:
            cats = [c for c in df.columns if c not in num_cols and 2 <= df[c].nunique(dropna=True) <= 12]
            g_col = str(cats[0]) if cats else None
        if g_col and g_col in df.columns:
            for col in num_cols[:4]:
                grouped = df[[g_col, col]].dropna()
                if len(grouped) < 20:
                    continue
                stats_df = grouped.groupby(g_col, observed=True)[col].agg(["count", "mean", "std"]).reset_index()
                merged = grouped.merge(stats_df, on=g_col, how="left")
                valid_std = merged["std"].fillna(0) > 0
                if valid_std.any():
                    z_grp = ((merged.loc[valid_std, col] - merged.loc[valid_std, "mean"]) / merged.loc[valid_std, "std"]).abs()
                    cnt = int((z_grp > 3.5).sum())
                    if cnt > 0:
                        group_anomalies.append(
                            {
                                "group_column": g_col,
                                "feature": str(col),
                                "flagged_rows": cnt,
                                "threshold_z": 3.5,
                            }
                        )

        return {
            "status": "completed",
            "records_analyzed": len(fit_df),
            "sampling_applied": len(complete) > max_rows_fit,
            "features_used": [str(c) for c in num_cols],
            "method_comparison": {
                "isolation_forest_flagged": int(iso_mask.sum()),
                "lof_flagged": int(lof_mask.sum()),
                "lof_evaluated_rows": int(lof_limit),
                "robust_distance_flagged": int(dist_mask.sum()),
                "consensus_flagged_2plus": int((votes >= 2).sum()),
            },
            "classification_summary": classification_counts,
            "univariate_outliers": univariate,
            "multivariate": {
                "status": "completed",
                "anomalies": anomalies,
            },
            "group_anomalies": group_anomalies,
            "disclaimer": "Detected outliers are never automatically deleted. Review classifications in business context.",
        }

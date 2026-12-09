"""Explainable AI & model reliability: permutation importance, SHAP, PDP, local explanations, and fairness."""

from __future__ import annotations

import warnings
from typing import Any

import numpy as np
import pandas as pd
from sklearn.inspection import permutation_importance

try:
    import shap
except ImportError:  # pragma: no cover
    shap = None


class ExplainabilityEngine:
    """Compute global, local, PDP, and fairness diagnostics for trained DecisionIQ pipelines."""

    def __init__(self, random_seed: int = 42):
        self.random_seed = random_seed

    def explain(
        self,
        ml_result: dict[str, Any],
        *,
        row_index: int = 0,
        sensitive_column: str | None = None,
    ) -> dict[str, Any]:
        artifacts = ml_result.get("_artifacts")
        if not artifacts:
            return {"status": "not_applicable", "reason": "No trained model artifacts available."}

        pipe = artifacts["pipeline"]
        X_test: pd.DataFrame = artifacts["X_test"]
        y_test: np.ndarray = artifacts["y_test"]
        task_type: str = ml_result["task_type"]

        if len(X_test) < 5:
            return {"status": "insufficient_data"}

        # 1. Permutation Importance on held-out test data
        scoring = "r2" if task_type == "regression" else "f1_weighted"
        X_perm = X_test.iloc[: min(len(X_test), 2000)]
        y_perm = y_test[: len(X_perm)]
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            perm = permutation_importance(pipe, X_perm, y_perm, n_repeats=5, random_state=self.random_seed, scoring=scoring)

        perm_list = sorted(
            [
                {
                    "feature": str(col),
                    "importance_mean": round(float(m), 5),
                    "importance_std": round(float(s), 5),
                }
                for col, m, s in zip(X_test.columns, perm.importances_mean, perm.importances_std)
            ],
            key=lambda d: abs(d["importance_mean"]),
            reverse=True,
        )

        # 2. Optional SHAP values on small sample
        shap_summary: list[dict[str, Any]] = []
        shap_method = "permutation_fallback"
        if shap is not None:
            try:
                prep = pipe.named_steps["preprocessor"]
                est = pipe.named_steps["model"]
                X_tr_sample = prep.transform(X_perm.iloc[: min(len(X_perm), 150)])
                f_names = artifacts.get("feature_names") or [f"f{i}" for i in range(X_tr_sample.shape[1])]
                explainer = shap.Explainer(est, X_tr_sample)
                sv = explainer(X_tr_sample)
                vals = np.abs(sv.values)
                if vals.ndim == 3:
                    vals = vals.mean(axis=2)
                mean_abs = vals.mean(axis=0)
                shap_summary = sorted(
                    [{"feature": str(f), "mean_abs_shap": round(float(v), 5)} for f, v in zip(f_names, mean_abs)],
                    key=lambda d: d["mean_abs_shap"],
                    reverse=True,
                )[:15]
                shap_method = "shap"
            except Exception:
                pass

        # 3. 1D Partial Dependence for top numeric feature
        pdp_curves: list[dict[str, Any]] = []
        top_num_feats = [
            item["feature"] for item in perm_list
            if item["feature"] in X_test.columns and pd.api.types.is_numeric_dtype(X_test[item["feature"]])
        ][:3]
        base_sample = X_perm.iloc[: min(len(X_perm), 300)].copy()
        for feat in top_num_feats:
            vals = base_sample[feat].dropna()
            if vals.nunique() < 3:
                continue
            grid = np.unique(np.quantile(vals, np.linspace(0.05, 0.95, 10)))
            points = []
            for gval in grid:
                mod = base_sample.copy()
                mod[feat] = gval
                if task_type == "binary_classification" and hasattr(pipe, "predict_proba"):
                    avg_pred = float(pipe.predict_proba(mod)[:, 1].mean())
                else:
                    avg_pred = float(pipe.predict(mod).mean())
                points.append({"x": round(float(gval), 4), "avg_prediction": round(avg_pred, 4)})
            pdp_curves.append({"feature": feat, "points": points})

        # 4. Local Prediction Explanation (perturbation-based leave-one-feature-at-median)
        idx = max(0, min(int(row_index), len(X_test) - 1))
        row_df = X_test.iloc[[idx]].copy()
        if task_type == "binary_classification" and hasattr(pipe, "predict_proba"):
            row_pred = float(pipe.predict_proba(row_df)[0, 1])
            base_pred = float(pipe.predict_proba(X_perm)[:, 1].mean())
        else:
            row_pred = float(pipe.predict(row_df)[0])
            base_pred = float(pipe.predict(X_perm).mean())

        local_contribs: list[dict[str, Any]] = []
        for col in X_test.columns[:15]:
            cf = row_df.copy()
            if pd.api.types.is_numeric_dtype(X_perm[col]):
                cf[col] = float(X_perm[col].median())
            else:
                mode_v = X_perm[col].mode()
                cf[col] = mode_v.iloc[0] if not mode_v.empty else row_df[col].iloc[0]
            if task_type == "binary_classification" and hasattr(pipe, "predict_proba"):
                cf_pred = float(pipe.predict_proba(cf)[0, 1])
            else:
                cf_pred = float(pipe.predict(cf)[0])
            local_contribs.append(
                {
                    "feature": str(col),
                    "observed_value": None if pd.isna(row_df[col].iloc[0]) else str(row_df[col].iloc[0]),
                    "contribution": round(row_pred - cf_pred, 5),
                }
            )
        local_contribs.sort(key=lambda d: abs(d["contribution"]), reverse=True)

        # 5. Fairness audit (when sensitive_column provided and present in X_test)
        fairness: dict[str, Any] = {"status": "not_applicable", "reason": "No sensitive attribute selected."}
        if sensitive_column and sensitive_column in X_test.columns and task_type in {"binary_classification", "regression"}:
            grp_series = X_test[sensitive_column].astype(str)
            preds = pipe.predict(X_test)
            groups = []
            for g_val, g_idx in grp_series.groupby(grp_series).groups.items():
                pos_indices = [X_test.index.get_loc(i) for i in g_idx]
                if len(pos_indices) < 10:
                    continue
                g_pred = preds[pos_indices]
                g_true = y_test[pos_indices]
                entry: dict[str, Any] = {"group": str(g_val), "count": len(pos_indices)}
                if task_type == "binary_classification":
                    entry["positive_prediction_rate"] = round(float((g_pred == 1).mean()), 4)
                    entry["accuracy"] = round(float((g_pred == g_true).mean()), 4)
                else:
                    entry["mean_prediction"] = round(float(np.mean(g_pred)), 4)
                    entry["mean_actual"] = round(float(np.mean(g_true)), 4)
                groups.append(entry)
            if len(groups) >= 2:
                fairness = {
                    "status": "evaluated",
                    "sensitive_column": sensitive_column,
                    "groups": groups[:12],
                    "disclaimer": "Group parity metrics are descriptive diagnostics only; passing a threshold does not guarantee absence of bias.",
                }

        return {
            "status": "completed",
            "explanation_method": shap_method,
            "permutation_importance": perm_list[:15],
            "shap_importance": shap_summary,
            "partial_dependence": pdp_curves,
            "local_explanation": {
                "test_row_index": idx,
                "baseline_expected_prediction": round(base_pred, 4),
                "row_prediction": round(row_pred, 4),
                "actual_target": str(y_test[idx]),
                "top_contributions": local_contribs[:10],
            },
            "fairness_audit": fairness,
        }

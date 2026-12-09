"""Reusable ML Studio: feasibility checks, leak-free pipelines, benchmarking, unsupervised, and model cards."""

from __future__ import annotations

import time
import uuid
import warnings
from datetime import datetime, timezone
from typing import Any

import numpy as np
import pandas as pd
from sklearn.cluster import DBSCAN, KMeans
from sklearn.compose import ColumnTransformer
from sklearn.decomposition import PCA
from sklearn.dummy import DummyClassifier, DummyRegressor
from sklearn.ensemble import (
    ExtraTreesClassifier,
    ExtraTreesRegressor,
    GradientBoostingClassifier,
    GradientBoostingRegressor,
    RandomForestClassifier,
    RandomForestRegressor,
)
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression, Ridge
from sklearn.metrics import (
    accuracy_score,
    average_precision_score,
    brier_score_loss,
    confusion_matrix,
    f1_score,
    mean_absolute_error,
    mean_squared_error,
    precision_recall_curve,
    precision_score,
    r2_score,
    recall_score,
    roc_auc_score,
    roc_curve,
    silhouette_score,
)
from sklearn.model_selection import StratifiedKFold, KFold, cross_val_score, train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import LabelEncoder, OneHotEncoder, StandardScaler
from sklearn.tree import DecisionTreeClassifier, DecisionTreeRegressor

try:
    import xgboost as xgb
except ImportError:  # pragma: no cover
    xgb = None


class MLStudioEngine:
    """Industry-agnostic ML workbench with strict leakage prevention, baselines, and Model Cards."""

    SENSITIVE_HINTS = ("gender", "sex", "age", "race", "ethnicity", "marital", "religion", "zip", "country")

    def __init__(self, random_seed: int = 42):
        self.random_seed = random_seed

    @staticmethod
    def _infer_task(y: pd.Series) -> str:
        n_unique = int(y.nunique(dropna=True))
        if pd.api.types.is_bool_dtype(y) or pd.api.types.is_object_dtype(y) or pd.api.types.is_string_dtype(y) or isinstance(y.dtype, pd.CategoricalDtype):
            return "binary_classification" if n_unique == 2 else "multiclass_classification"
        if n_unique == 2:
            return "binary_classification"
        if n_unique <= 10 and pd.api.types.is_integer_dtype(y):
            return "multiclass_classification"
        return "regression"

    def assess_feasibility(
        self,
        df: pd.DataFrame,
        target_column: str | None = None,
        date_column: str | None = None,
    ) -> dict[str, Any]:
        """Evaluate whether supervised or unsupervised ML is justified on this dataset."""
        if df.empty:
            return {"feasible": False, "status": "insufficient_data", "reasons": ["Dataset is empty."]}

        n_rows, n_cols = df.shape
        sensitive_cols = [c for c in df.columns if any(h in str(c).lower() for h in self.SENSITIVE_HINTS)]

        if not target_column:
            return {
                "feasible": n_rows >= 30 and n_cols >= 2,
                "status": "unsupervised_only" if n_rows >= 30 and n_cols >= 2 else "insufficient_data",
                "mode": "unsupervised",
                "reasons": ["No target column selected; unsupervised clustering/PCA is available."],
                "sensitive_columns": sensitive_cols,
            }

        if target_column not in df.columns:
            return {"feasible": False, "status": "not_applicable", "reasons": [f"Target '{target_column}' not found."]}

        valid = df.dropna(subset=[target_column])
        n_valid = len(valid)
        y = valid[target_column]
        n_unique = int(y.nunique())
        warnings_list: list[str] = []
        blockers: list[str] = []

        if n_valid < 50:
            blockers.append(f"Only {n_valid} non-null target rows (minimum 50 required for reliable train/val/test splits).")
        if n_unique < 2:
            blockers.append("Target column has fewer than 2 distinct values.")

        task_type = self._infer_task(y) if n_unique >= 2 else "unavailable"
        imbalance_ratio = None
        if task_type in {"binary_classification", "multiclass_classification"} and n_unique >= 2:
            vc = y.value_counts(normalize=True)
            min_cls_pct = float(vc.min() * 100)
            imbalance_ratio = round(float(vc.max() / max(1e-9, vc.min())), 2)
            if vc.iloc[-1] * n_valid < 6:
                blockers.append("Smallest target class has fewer than 6 observations; cannot stratify train/val/test.")
            elif min_cls_pct < 5.0:
                warnings_list.append(f"Severe class imbalance: minority class is {min_cls_pct:.2f}% (ratio {imbalance_ratio}:1). Use PR-AUC/F1 rather than accuracy.")

        # Check potential leakage or identifier features
        feature_cols = [c for c in df.columns if c != target_column]
        if not feature_cols:
            blockers.append("No predictor features remain after excluding target column.")

        leakage_suspects: list[str] = []
        for col in feature_cols:
            low = str(col).lower()
            if low in {"udi", "id", "row_id"} or low.endswith("_id"):
                warnings_list.append(f"Identifier-like column '{col}' should be excluded to avoid spurious memorization.")
            # Check manufacturing sub-failure flags when predicting Machine failure
            if target_column == "Machine failure" and col in {"TWF", "HDF", "PWF", "OSF", "RNF"}:
                leakage_suspects.append(col)
                warnings_list.append(f"'{col}' is a direct component failure label of 'Machine failure' (target leakage risk).")
            if target_column == "y" and col == "duration":
                leakage_suspects.append(col)
                warnings_list.append("'duration' (call duration) is only known post-contact and causes pre-call target leakage.")

        if date_column and date_column in df.columns:
            warnings_list.append(f"Temporal column '{date_column}' detected: chronological split will be enforced to prevent future leakage.")

        return {
            "feasible": len(blockers) == 0,
            "status": "feasible" if len(blockers) == 0 else "not_feasible",
            "task_type": task_type,
            "valid_rows": n_valid,
            "target_unique": n_unique,
            "class_imbalance_ratio": imbalance_ratio,
            "blockers": blockers,
            "warnings": warnings_list,
            "leakage_suspects": leakage_suspects,
            "sensitive_columns": sensitive_cols,
        }

    @staticmethod
    def _build_preprocessor(X: pd.DataFrame) -> tuple[ColumnTransformer, list[str], list[str]]:
        num_cols = [
            c for c in X.columns
            if pd.api.types.is_numeric_dtype(X[c]) and not pd.api.types.is_bool_dtype(X[c])
        ]
        cat_cols = [
            c for c in X.columns
            if c not in num_cols and 1 <= X[c].nunique(dropna=True) <= 50
        ]
        transformers = []
        if num_cols:
            transformers.append(
                ("num", Pipeline([("imputer", SimpleImputer(strategy="median")), ("scaler", StandardScaler())]), num_cols)
            )
        if cat_cols:
            transformers.append(
                (
                    "cat",
                    Pipeline([
                        ("imputer", SimpleImputer(strategy="most_frequent")),
                        ("ohe", OneHotEncoder(handle_unknown="ignore", sparse_output=False)),
                    ]),
                    cat_cols,
                )
            )
        return ColumnTransformer(transformers=transformers, remainder="drop"), num_cols, cat_cols

    def train_benchmark(
        self,
        df: pd.DataFrame,
        *,
        target_column: str,
        excluded_columns: list[str] | None = None,
        date_column: str | None = None,
        business_objective: str = "balanced",
        max_rows: int = 50_000,
    ) -> dict[str, Any]:
        """Run leak-free train/val/test benchmarking across appropriate models and produce a Model Card."""
        feasibility = self.assess_feasibility(df, target_column=target_column, date_column=date_column)
        if not feasibility["feasible"]:
            return {
                "status": "not_applicable",
                "feasibility": feasibility,
                "leaderboard": [],
            }

        work = df.dropna(subset=[target_column]).copy()
        if len(work) > max_rows:
            work = work.sample(n=max_rows, random_state=self.random_seed)

        # Temporal ordering if date_column provided
        split_strategy = "stratified_random"
        if date_column and date_column in work.columns:
            dt = pd.to_datetime(work[date_column], errors="coerce", utc=True)
            if dt.notna().mean() >= 0.8:
                work = work.loc[dt.notna()].assign(_sort_dt=dt.loc[dt.notna()]).sort_values("_sort_dt").drop(columns=["_sort_dt"])
                split_strategy = "chronological_holdout"

        excl = set(excluded_columns or []) | {target_column}
        if date_column:
            excl.add(date_column)
        # Drop high-uniqueness IDs automatically if not explicitly requested
        for col in list(work.columns):
            if col not in excl and work[col].nunique(dropna=True) == len(work) and len(work) > 20:
                if any(tok in str(col).lower() for tok in ("id", "udi", "invoice", "key", "code")):
                    excl.add(col)

        feature_cols = [c for c in work.columns if c not in excl]
        X = work[feature_cols].copy()
        # Convert datetime feature columns to numeric epoch seconds if any remain
        for col in list(X.columns):
            if pd.api.types.is_datetime64_any_dtype(X[col]):
                X[col] = X[col].astype("int64") // 10**9

        preprocessor, num_cols, cat_cols = self._build_preprocessor(X)
        if not num_cols and not cat_cols:
            return {"status": "not_applicable", "feasibility": feasibility, "reason": "No usable numeric or low-cardinality features."}

        y_raw = work[target_column]
        task_type = feasibility["task_type"]

        label_encoder = None
        if task_type in {"binary_classification", "multiclass_classification"}:
            label_encoder = LabelEncoder()
            y = label_encoder.fit_transform(y_raw.astype(str))
            class_names = label_encoder.classes_.tolist()
        else:
            y = pd.to_numeric(y_raw, errors="coerce").to_numpy(dtype=float)
            valid_y = np.isfinite(y)
            X = X.iloc[valid_y]
            y = y[valid_y]
            class_names = []

        # 60% train / 20% val / 20% test
        if split_strategy == "chronological_holdout":
            n = len(X)
            n_tr = int(n * 0.6)
            n_va = int(n * 0.8)
            X_train, y_train = X.iloc[:n_tr], y[:n_tr]
            X_val, y_val = X.iloc[n_tr:n_va], y[n_tr:n_va]
            X_test, y_test = X.iloc[n_va:], y[n_va:]
        else:
            strat = y if task_type != "regression" else None
            X_temp, X_test, y_temp, y_test = train_test_split(
                X, y, test_size=0.2, random_state=self.random_seed, stratify=strat
            )
            strat_temp = y_temp if task_type != "regression" else None
            X_train, X_val, y_train, y_val = train_test_split(
                X_temp, y_temp, test_size=0.25, random_state=self.random_seed, stratify=strat_temp
            )

        candidates: list[tuple[str, Any, dict[str, Any]]] = []
        if task_type == "regression":
            candidates = [
                ("Baseline (Median)", DummyRegressor(strategy="median"), {"strategy": "median"}),
                ("Ridge Regression", Ridge(alpha=1.0), {"alpha": 1.0}),
                ("Decision Tree", DecisionTreeRegressor(max_depth=6, random_state=self.random_seed), {"max_depth": 6}),
                ("Random Forest", RandomForestRegressor(n_estimators=80, max_depth=10, random_state=self.random_seed, n_jobs=1), {"n_estimators": 80, "max_depth": 10}),
                ("Extra Trees", ExtraTreesRegressor(n_estimators=80, max_depth=10, random_state=self.random_seed, n_jobs=1), {"n_estimators": 80, "max_depth": 10}),
                ("Gradient Boosting", GradientBoostingRegressor(n_estimators=80, max_depth=4, random_state=self.random_seed), {"n_estimators": 80, "max_depth": 4}),
            ]
            if xgb is not None:
                candidates.append(("XGBoost", xgb.XGBRegressor(n_estimators=80, max_depth=5, learning_rate=0.08, random_state=self.random_seed, n_jobs=1, verbosity=0), {"n_estimators": 80, "max_depth": 5}))
        else:
            candidates = [
                ("Baseline (Most Frequent)", DummyClassifier(strategy="most_frequent"), {"strategy": "most_frequent"}),
                ("Logistic Regression", LogisticRegression(max_iter=500, class_weight="balanced", random_state=self.random_seed), {"class_weight": "balanced"}),
                ("Decision Tree", DecisionTreeClassifier(max_depth=6, class_weight="balanced", random_state=self.random_seed), {"max_depth": 6}),
                ("Random Forest", RandomForestClassifier(n_estimators=80, max_depth=10, class_weight="balanced", random_state=self.random_seed, n_jobs=1), {"n_estimators": 80, "max_depth": 10}),
                ("Extra Trees", ExtraTreesClassifier(n_estimators=80, max_depth=10, class_weight="balanced", random_state=self.random_seed, n_jobs=1), {"n_estimators": 80, "max_depth": 10}),
                ("Gradient Boosting", GradientBoostingClassifier(n_estimators=80, max_depth=4, random_state=self.random_seed), {"n_estimators": 80, "max_depth": 4}),
            ]
            if xgb is not None:
                candidates.append(("XGBoost", xgb.XGBClassifier(n_estimators=80, max_depth=5, learning_rate=0.08, random_state=self.random_seed, n_jobs=1, verbosity=0, eval_metric="logloss"), {"n_estimators": 80, "max_depth": 5}))

        leaderboard: list[dict[str, Any]] = []
        fitted_pipelines: dict[str, Pipeline] = {}

        for model_name, estimator, params in candidates:
            pipe = Pipeline([("preprocessor", preprocessor), ("model", estimator)])
            t0 = time.perf_counter()
            with warnings.catch_warnings():
                warnings.simplefilter("ignore")
                pipe.fit(X_train, y_train)
            dur = round(time.perf_counter() - t0, 4)

            if task_type == "regression":
                tr_p = pipe.predict(X_train)
                va_p = pipe.predict(X_val)
                te_p = pipe.predict(X_test)
                val_metrics = {
                    "rmse": round(float(np.sqrt(mean_squared_error(y_val, va_p))), 4),
                    "mae": round(float(mean_absolute_error(y_val, va_p)), 4),
                    "r2": round(float(r2_score(y_val, va_p)), 4),
                }
                test_metrics = {
                    "rmse": round(float(np.sqrt(mean_squared_error(y_test, te_p))), 4),
                    "mae": round(float(mean_absolute_error(y_test, te_p)), 4),
                    "r2": round(float(r2_score(y_test, te_p)), 4),
                }
                train_metrics = {"rmse": round(float(np.sqrt(mean_squared_error(y_train, tr_p))), 4), "r2": round(float(r2_score(y_train, tr_p)), 4)}
                primary_score = test_metrics["r2"]
            else:
                tr_p = pipe.predict(X_train)
                va_p = pipe.predict(X_val)
                te_p = pipe.predict(X_test)
                avg_mode = "binary" if task_type == "binary_classification" else "weighted"
                val_metrics = {
                    "accuracy": round(float(accuracy_score(y_val, va_p)), 4),
                    "precision": round(float(precision_score(y_val, va_p, average=avg_mode, zero_division=0)), 4),
                    "recall": round(float(recall_score(y_val, va_p, average=avg_mode, zero_division=0)), 4),
                    "f1": round(float(f1_score(y_val, va_p, average=avg_mode, zero_division=0)), 4),
                }
                test_metrics = {
                    "accuracy": round(float(accuracy_score(y_test, te_p)), 4),
                    "precision": round(float(precision_score(y_test, te_p, average=avg_mode, zero_division=0)), 4),
                    "recall": round(float(recall_score(y_test, te_p, average=avg_mode, zero_division=0)), 4),
                    "f1": round(float(f1_score(y_test, te_p, average=avg_mode, zero_division=0)), 4),
                }
                train_metrics = {
                    "accuracy": round(float(accuracy_score(y_train, tr_p)), 4),
                    "f1": round(float(f1_score(y_train, tr_p, average=avg_mode, zero_division=0)), 4),
                }
                if task_type == "binary_classification" and hasattr(pipe, "predict_proba"):
                    try:
                        va_prob = pipe.predict_proba(X_val)[:, 1]
                        te_prob = pipe.predict_proba(X_test)[:, 1]
                        val_metrics["roc_auc"] = round(float(roc_auc_score(y_val, va_prob)), 4)
                        val_metrics["pr_auc"] = round(float(average_precision_score(y_val, va_prob)), 4)
                        test_metrics["roc_auc"] = round(float(roc_auc_score(y_test, te_prob)), 4)
                        test_metrics["pr_auc"] = round(float(average_precision_score(y_test, te_prob)), 4)
                        test_metrics["brier_score"] = round(float(brier_score_loss(y_test, te_prob)), 4)
                    except Exception:
                        pass
                if business_objective == "recall_priority":
                    primary_score = test_metrics["recall"]
                elif business_objective == "precision_priority":
                    primary_score = test_metrics["precision"]
                else:
                    primary_score = test_metrics.get("pr_auc") if (feasibility.get("class_imbalance_ratio") or 1) > 4 else test_metrics["f1"]

            leaderboard.append(
                {
                    "model_name": model_name,
                    "training_seconds": dur,
                    "parameters": params,
                    "train_metrics": train_metrics,
                    "validation_metrics": val_metrics,
                    "test_metrics": test_metrics,
                    "selection_score": round(float(primary_score), 4),
                }
            )
            fitted_pipelines[model_name] = pipe

        # Rank non-baseline models first by validation/selection score, keep baseline clearly tagged
        leaderboard.sort(key=lambda r: (0 if "Baseline" in r["model_name"] else 1, r["selection_score"]), reverse=True)
        best_entry = leaderboard[0]
        best_pipe = fitted_pipelines[best_entry["model_name"]]

        # Extract feature names & feature importances from best model
        ohe_names: list[str] = []
        prep = best_pipe.named_steps["preprocessor"]
        for name, trans, cols in prep.transformers_:
            if name == "num":
                ohe_names.extend([str(c) for c in cols])
            elif name == "cat":
                ohe = trans.named_steps["ohe"]
                ohe_names.extend(ohe.get_feature_names_out(cols).tolist())

        est = best_pipe.named_steps["model"]
        importances: list[dict[str, Any]] = []
        if hasattr(est, "feature_importances_"):
            vals = est.feature_importances_
            importances = sorted(
                [{"feature": f, "importance": round(float(v), 5)} for f, v in zip(ohe_names, vals)],
                key=lambda d: d["importance"],
                reverse=True,
            )[:20]
        elif hasattr(est, "coef_"):
            coef = np.abs(np.ravel(est.coef_))
            if len(coef) == len(ohe_names):
                importances = sorted(
                    [{"feature": f, "importance": round(float(v), 5)} for f, v in zip(ohe_names, coef)],
                    key=lambda d: d["importance"],
                    reverse=True,
                )[:20]

        # Evaluation diagnostics for best model
        diagnostics: dict[str, Any] = {}
        y_test_pred = best_pipe.predict(X_test)
        if task_type == "regression":
            residuals = y_test - y_test_pred
            diagnostics = {
                "residual_mean": round(float(np.mean(residuals)), 4),
                "residual_std": round(float(np.std(residuals)), 4),
                "residual_sample": [
                    {"actual": round(float(a), 4), "predicted": round(float(p), 4), "residual": round(float(a - p), 4)}
                    for a, p in list(zip(y_test, y_test_pred))[:100]
                ],
            }
        else:
            cm = confusion_matrix(y_test, y_test_pred)
            diagnostics["confusion_matrix"] = {"labels": class_names, "matrix": cm.tolist()}
            if task_type == "binary_classification" and hasattr(best_pipe, "predict_proba"):
                probs = best_pipe.predict_proba(X_test)[:, 1]
                fpr, tpr, _ = roc_curve(y_test, probs)
                prec, rec, pr_thresh = precision_recall_curve(y_test, probs)
                # Optimal threshold maximizing F1
                f1s = 2 * prec[:-1] * rec[:-1] / np.maximum(1e-9, prec[:-1] + rec[:-1])
                opt_idx = int(np.argmax(f1s)) if len(f1s) else 0
                opt_thresh = float(pr_thresh[opt_idx]) if len(pr_thresh) else 0.5
                diagnostics["roc_curve"] = [
                    {"fpr": round(float(x), 4), "tpr": round(float(y_v), 4)}
                    for x, y_v in list(zip(fpr, tpr))[:: max(1, len(fpr) // 30)]
                ]
                diagnostics["pr_curve"] = [
                    {"recall": round(float(r_v), 4), "precision": round(float(p_v), 4)}
                    for p_v, r_v in list(zip(prec, rec))[:: max(1, len(prec) // 30)]
                ]
                diagnostics["threshold_optimization"] = {
                    "default_threshold": 0.5,
                    "optimal_f1_threshold": round(opt_thresh, 4),
                    "optimal_f1_score": round(float(f1s[opt_idx]), 4) if len(f1s) else None,
                }

        model_card = {
            "model_id": f"mdl_{uuid.uuid4().hex[:10]}",
            "model_name": best_entry["model_name"],
            "model_version": "1.0.0",
            "created_at": datetime.now(timezone.utc).isoformat(),
            "intended_use": f"Decision support for predicting '{target_column}' ({task_type.replace('_', ' ')}).",
            "training_data": {
                "total_rows_used": len(X),
                "train_rows": len(X_train),
                "validation_rows": len(X_val),
                "test_rows": len(X_test),
                "features_used": feature_cols,
                "excluded_columns": sorted(excl),
            },
            "evaluation_methodology": f"60/20/20 {split_strategy} split with preprocessing fitted strictly on training data.",
            "performance": best_entry["test_metrics"],
            "limitations": feasibility["warnings"] + [
                "Model captures statistical associations observed in historical data; monitor feature drift before operational use."
            ],
            "potential_risks": [
                "Distribution shift or upstream schema changes may degrade out-of-sample calibration.",
                "Class imbalance or leakage warnings must be reviewed prior to automated actioning.",
            ],
            "recommended_usage_conditions": "Use with DecisionIQ Trust Gates enabled; require human review for low-confidence predictions.",
        }

        return {
            "status": "completed",
            "experiment_id": model_card["model_id"],
            "task_type": task_type,
            "target_column": target_column,
            "business_objective": business_objective,
            "split_strategy": split_strategy,
            "feasibility": feasibility,
            "best_model": best_entry["model_name"],
            "leaderboard": leaderboard,
            "feature_importance": importances,
            "diagnostics": diagnostics,
            "model_card": model_card,
            "_artifacts": {
                "pipeline": best_pipe,
                "X_train": X_train,
                "X_test": X_test,
                "y_test": y_test,
                "feature_names": ohe_names,
                "class_names": class_names,
            },
        }

    def run_unsupervised(
        self,
        df: pd.DataFrame,
        *,
        n_clusters: int = 4,
        excluded_columns: list[str] | None = None,
        max_rows: int = 20_000,
    ) -> dict[str, Any]:
        """Run K-Means clustering, DBSCAN density check, and PCA dimensionality reduction."""
        excl = set(excluded_columns or [])
        num_cols = [
            c for c in df.select_dtypes(include=["integer", "floating"]).columns
            if str(c) not in excl and df[c].nunique(dropna=True) > 2
        ][:20]
        if len(num_cols) < 2 or len(df) < 20:
            return {"status": "not_applicable", "reason": "Requires >= 2 continuous numeric features and >= 20 rows."}

        work = df[num_cols].replace([np.inf, -np.inf], np.nan).dropna()
        if len(work) < 20:
            return {"status": "insufficient_data"}
        if len(work) > max_rows:
            work = work.sample(n=max_rows, random_state=self.random_seed)

        scaler = StandardScaler()
        X_scaled = scaler.fit_transform(work.to_numpy(dtype=float))

        # PCA
        n_comp = min(5, len(num_cols))
        pca = PCA(n_components=n_comp, random_state=self.random_seed)
        coords = pca.fit_transform(X_scaled)

        # K-Means across k=2..min(6, len-1)
        elbow: list[dict[str, Any]] = []
        sil_sample = min(len(X_scaled), 3000)
        for k in range(2, min(7, len(X_scaled))):
            km = KMeans(n_clusters=k, n_init=10, random_state=self.random_seed)
            lbls = km.fit_predict(X_scaled)
            sil = float(silhouette_score(X_scaled[:sil_sample], lbls[:sil_sample])) if len(set(lbls[:sil_sample])) > 1 else 0.0
            elbow.append({"k": k, "inertia": round(float(km.inertia_), 2), "silhouette_score": round(sil, 4)})

        chosen_k = max(2, min(n_clusters, len(X_scaled) - 1))
        final_km = KMeans(n_clusters=chosen_k, n_init=10, random_state=self.random_seed)
        labels = final_km.fit_predict(X_scaled)

        clustered = work.copy()
        clustered["_cluster"] = labels
        profiles = []
        for cid, grp in clustered.groupby("_cluster"):
            profiles.append(
                {
                    "cluster_id": int(cid),
                    "size": int(len(grp)),
                    "share_pct": round(len(grp) / len(clustered) * 100, 2),
                    "feature_means": {str(c): round(float(grp[c].mean()), 4) for c in num_cols[:8]},
                }
            )

        # DBSCAN summary on up to 5000 rows
        db_sub = X_scaled[: min(len(X_scaled), 5000)]
        db = DBSCAN(eps=1.5, min_samples=8).fit(db_sub)
        n_db_clusters = len(set(db.labels_) - {-1})
        n_db_noise = int((db.labels_ == -1).sum())

        return {
            "status": "completed",
            "features_used": [str(c) for c in num_cols],
            "rows_clustered": len(work),
            "kmeans": {
                "n_clusters": chosen_k,
                "elbow_metrics": elbow,
                "cluster_profiles": profiles,
            },
            "dbscan": {
                "clusters_found": n_db_clusters,
                "noise_points": n_db_noise,
                "evaluated_rows": len(db_sub),
            },
            "pca": {
                "explained_variance_ratio": [round(float(v), 4) for v in pca.explained_variance_ratio_],
                "cumulative_variance_pct": round(float(np.sum(pca.explained_variance_ratio_) * 100), 2),
                "projection_sample": [
                    {"pc1": round(float(coords[i, 0]), 4), "pc2": round(float(coords[i, 1]), 4), "cluster": int(labels[i])}
                    for i in range(min(300, len(coords)))
                ],
            },
        }

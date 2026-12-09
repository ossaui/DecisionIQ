# DecisionIQ — Machine Learning & Explainability Methodology

## Feasibility Gate (`MLStudioEngine.assess_feasibility`)
Before training, DecisionIQ evaluates:
- Non-null target sample size (minimum 50 rows; minimum 6 samples per class for stratified splits).
- Task type inference (`regression`, `binary_classification`, `multiclass_classification`).
- Class imbalance ratio (switches default selection criterion from F1 to PR-AUC when imbalance $> 4:1$ and warns users).
- Potential target leakage (e.g., identifier columns, manufacturing sub-failure flags `TWF/HDF/PWF/OSF/RNF`, post-contact `duration` in banking).

## Leak-Free Pipelines & Splits
- `ColumnTransformer` (median/mode imputation, `StandardScaler`, `OneHotEncoder(handle_unknown='ignore')`) is wrapped inside `sklearn.pipeline.Pipeline` and fitted **strictly** on training splits.
- **Temporal datasets:** Chronological 60/20/20 train/val/test split prevents future-data leakage.
- **Non-temporal datasets:** Stratified (classification) or random (regression) 60/20/20 split.
- **Models Benchmarked:** Baseline (`DummyClassifier`/`DummyRegressor`), Ridge / Logistic Regression, Decision Tree, Random Forest, Extra Trees, Gradient Boosting, and XGBoost.
- **Unsupervised:** K-Means (silhouette & inertia sweep $k=2..6$), DBSCAN density clustering, and PCA.
- **Forecasting (`ForecastingEngine`):** Seasonal Naive baseline, Exponential Smoothing (Holt-Winters), ARIMA(1,1,1), and Causal Lag Ridge with strictly out-of-sample backtesting and 80%/95% prediction intervals.

## Explainability & Model Card (`ExplainabilityEngine`)
- Held-out test Permutation Importance, optional SHAP values, 1D Partial Dependence curves, local perturbation-based prediction attribution, group fairness diagnostics, and a structured Model Card.

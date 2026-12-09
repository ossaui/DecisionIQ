import json
import sqlite3

import numpy as np
import pandas as pd
import pytest

from decisioniq.ai import AIAnalystEngine, UnsafeQueryError
from decisioniq.business import BusinessIntelligenceEngine, DiagnosticEngine
from decisioniq.consistency import DataConsistencyEngine
from decisioniq.decision import DecisionStudioEngine
from decisioniq.ingestion import UniversalDataLoader
from decisioniq.ml import ExplainabilityEngine, ForecastingEngine, MLStudioEngine
from decisioniq.profiling.advanced_stats import AdvancedStatisticsEngine
from decisioniq.profiling.anomaly_intelligence import AnomalyIntelligenceEngine
from decisioniq.profiling.feature_intelligence import FeatureIntelligenceEngine
from decisioniq.profiling.temporal_intelligence import TemporalIntelligenceEngine
from decisioniq.reporting import ReportGenerator
from decisioniq.semantic import SemanticClassifier
from decisioniq.transformation import TransformationPipeline, TransformationStep
from decisioniq.validation import DataQualityEngine


@pytest.fixture
def sample_business_df():
    rng = np.random.default_rng(42)
    n = 180
    dates = pd.date_range("2025-01-01", periods=n, freq="D")
    segment = np.where(np.arange(n) % 3 == 0, "North", np.where(np.arange(n) % 3 == 1, "South", "West"))
    qty = rng.integers(1, 25, size=n)
    price = rng.uniform(10.0, 120.0, size=n).round(2)
    cost = (price * 0.6 + rng.normal(0, 2.0, size=n)).round(2)
    churn = ((qty < 6) & (price > 70)).astype(int)
    df = pd.DataFrame({
        "order_id": [f"ORD-{1000+i}" for i in range(n)],
        "order_date": dates,
        "region": segment,
        "quantity": qty,
        "unit_price": price,
        "unit_cost": cost,
        "total_amount": (qty * price).round(2),
        "churn_flag": churn,
    })
    df.loc[0, "region"] = " north "
    df.loc[1, "unit_price"] = 999.0  # outlier
    df.loc[2, "total_amount"] = 1.0  # reconciliation mismatch
    return df


def test_universal_loader_formats(tmp_path, sample_business_df):
    loader = UniversalDataLoader({"storage": {"raw_path": str(tmp_path / "raw")}, "ingestion": {"supported_formats": ["csv", "xlsx", "parquet", "json", "sqlite"], "preserve_raw_data": True, "calculate_file_hash": True}})
    # Semicolon CSV
    csv_path = tmp_path / "semi.csv"
    sample_business_df.head(20).to_csv(csv_path, sep=";", index=False)
    df_csv, meta_csv = loader.load_universal(csv_path)
    assert len(df_csv) == 20
    assert meta_csv.delimiter == ";"

    # JSON
    json_path = tmp_path / "data.json"
    json_path.write_text(sample_business_df.head(15).to_json(orient="records", date_format="iso"), encoding="utf-8")
    df_json, _ = loader.load_universal(json_path)
    assert len(df_json) == 15

    # SQLite
    db_path = tmp_path / "sample.sqlite"
    with sqlite3.connect(db_path) as conn:
        sample_business_df.head(12).to_sql("orders", conn, index=False)
    assert loader.list_sqlite_tables(db_path) == ["orders"]
    df_sql, meta_sql = loader.load_universal(db_path, table_name="orders")
    assert len(df_sql) == 12
    assert meta_sql.source_table == "orders"


def test_semantic_consistency_quality_and_transformations(sample_business_df):
    sem = SemanticClassifier(overrides={"unit_cost": "monetary"}).classify(sample_business_df)
    roles = {c["column_name"]: c["effective_semantic_type"] for c in sem["columns"]}
    assert roles["order_id"] in {"primary_identifier", "transaction_identifier"}
    assert roles["order_date"] == "datetime"
    assert roles["unit_cost"] == "monetary"

    cons = DataConsistencyEngine().analyze(sample_business_df)
    issue_types = {i["issue_type"] for i in cons["issues"]}
    assert "inconsistent_category_naming" in issue_types
    assert "inconsistent_transaction_totals" in issue_types

    # Preview & reversible apply
    step = TransformationStep(operation="normalize_case", columns=["region"], params={"case": "title"}, reason="Fix region casing")
    prev = TransformationPipeline.preview(sample_business_df, step)
    assert prev["reversible"] is True
    cleaned, hist = TransformationPipeline.apply_recipe(sample_business_df, [step])
    assert hist[0]["rows_after"] == len(sample_business_df)
    assert " north " not in cleaned["region"].values

    q = DataQualityEngine().evaluate(cleaned, consistency_report=DataConsistencyEngine().analyze(cleaned))
    assert q["overall_measured_quality_score"] is not None
    assert any(d["dimension"] == "accuracy_proxies" and d["measurement_type"] == "inferred_proxy" for d in q["dimensions"])


def test_analytics_ml_forecasting_decision_ai_and_reports(sample_business_df):
    adv = AdvancedStatisticsEngine().analyze(sample_business_df)
    assert adv["status"] == "completed"
    assert len(adv["group_comparisons"]) >= 1

    feat = FeatureIntelligenceEngine().analyze(sample_business_df, target_column="churn_flag")
    assert feat["status"] == "completed"

    anom = AnomalyIntelligenceEngine().analyze(sample_business_df)
    assert anom["status"] == "completed"
    assert anom["method_comparison"]["isolation_forest_flagged"] >= 1

    temp = TemporalIntelligenceEngine().analyze(sample_business_df, date_column="order_date", value_column="total_amount")
    assert temp["status"] == "completed"
    assert temp["forecasting_readiness"]["ready"] is True

    # Dataset without dates -> honest not_applicable
    no_date = sample_business_df.drop(columns=["order_date"])
    assert TemporalIntelligenceEngine().analyze(no_date)["status"] == "not_applicable"

    bi = BusinessIntelligenceEngine().analyze(sample_business_df, industry="generic")
    assert bi["status"] == "completed"
    diag = DiagnosticEngine().diagnose(sample_business_df, metric_column="total_amount", dimension_column="region")
    assert diag["status"] == "completed"

    # ML Studio + Explainability
    ml = MLStudioEngine().train_benchmark(sample_business_df, target_column="churn_flag", date_column="order_date")
    assert ml["status"] == "completed"
    assert ml["split_strategy"] == "chronological_holdout"
    assert len(ml["leaderboard"]) >= 4
    exp = ExplainabilityEngine().explain(ml)
    assert exp["status"] == "completed"
    assert len(exp["permutation_importance"]) >= 1

    unsup = MLStudioEngine().run_unsupervised(sample_business_df, n_clusters=3)
    assert unsup["status"] == "completed"

    fc = ForecastingEngine().forecast(sample_business_df, date_column="order_date", value_column="total_amount", horizon=10)
    assert fc["status"] == "completed"
    assert len(fc["forecast"]) == 10

    # Prescriptive Decision Studio + Trust
    dec = DecisionStudioEngine().simulate_what_if(sample_business_df, demand_change_pct=15, cost_change_pct=10)
    assert dec["status"] == "completed"
    opt = DecisionStudioEngine().optimize_allocation(sample_business_df, group_col="region", value_col="total_amount", total_budget=50000)
    assert opt["status"] == "completed"
    assert pytest.approx(sum(a["recommended_budget"] for a in opt["allocations"]), rel=1e-3) == 50000
    trust = DecisionStudioEngine().evaluate_reliability_and_trust(sample_business_df, ml_report=ml, scenario_report=dec)
    assert trust["status"] == "completed"

    # Grounded AI Analyst & SQL Guard
    ai = AIAnalystEngine()
    ans = ai.answer("What are the biggest problems in my dataset?", df=sample_business_df, context={"dataset_name": "sample", "industry": "generic"})
    assert ans["mode"] == "deterministic_grounded"
    sql_ans = ai.run_readonly_sql(sample_business_df, "SELECT COUNT(*) AS n FROM dataset")
    assert sql_ans["rows"][0]["n"] == len(sample_business_df)
    with pytest.raises(UnsafeQueryError):
        ai.validate_readonly_sql("DROP TABLE dataset")
    with pytest.raises(UnsafeQueryError):
        ai.validate_readonly_sql("SELECT * FROM read_csv('secret.csv')")

    # Reports: PDF, HTML, JSON, CSV, XLSX
    payload = ReportGenerator.build_report_payload("executive", dataset_name="sample", industry="generic", row_count=len(sample_business_df), column_count=len(sample_business_df.columns), context={"business": bi, "trust": trust})
    for fmt in ("pdf", "html", "json", "csv", "xlsx"):
        raw, _, _ = ReportGenerator.export_bytes(payload, fmt)
        assert len(raw) > 50

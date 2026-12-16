"""Phase 3 tests for canonical analytical contracts, exports, and inspect metadata."""

from __future__ import annotations

import csv
import io
import json
from datetime import date, timedelta

import numpy as np
import pandas as pd
import pytest
from fastapi.testclient import TestClient

from decisioniq.analytics import (
    AnalyticalRecord,
    AnalyticalTable,
    flatten_record,
    table_to_csv,
)
from decisioniq.analytics.schemas import SamplingMetadata, SourceInfo
from decisioniq.api.main import create_app


@pytest.fixture
def client(tmp_path):
    app = create_app(db_path=tmp_path / "phase3.db", processed_dir=tmp_path / "processed")
    return TestClient(app)


def _upload(client: TestClient, df: pd.DataFrame, name: str = "phase3.csv", auto_analyze: bool = True) -> str:
    response = client.post(
        "/api/v1/datasets/upload",
        data={"project_id": "proj_default", "industry": "generic", "auto_analyze": str(auto_analyze).lower()},
        files={"file": (name, df.to_csv(index=False).encode("utf-8"), "text/csv")},
    )
    assert response.status_code == 201, response.text
    return response.json()["dataset"]["id"]


@pytest.fixture
def dataset_id(client):
    rows = 160
    rng = np.random.default_rng(7)
    dates = [date(2026, 1, 1) + timedelta(days=i % 120) for i in range(rows)]
    numeric = np.linspace(10, 400, rows) + rng.normal(0, 5, rows)
    frame = pd.DataFrame(
        {
            "quantity": numeric.round(4),
            "cost": (numeric * 0.4 + rng.normal(0, 2, rows)).round(4),
            "constant_col": [7.0] * rows,
            "region": ["North", "South", "East", "West"] * (rows // 4),
            "high_cardinality_text": [f"category_{i}" for i in range(rows)],
            "event_date": [d.isoformat() for d in dates],
            "target": [1 if i % 3 == 0 else 0 for i in range(rows)],
        }
    )
    frame.loc[::17, "quantity"] = np.nan
    frame.loc[::29, "region"] = None
    frame.loc[0, "quantity"] = -50.0
    return _upload(client, frame)


def test_inspect_column_preserves_histogram_boundaries_and_metadata(client, dataset_id):
    inspection = client.get(f"/api/v1/datasets/{dataset_id}/columns/quantity/inspect").json()
    meta = inspection["distribution_metadata"]
    bins = inspection["distribution_bins"]
    assert meta["kind"] == "histogram"
    assert meta["method"] == "numpy.histogram_equal_width"
    assert meta["sampled"] is False
    assert meta["bins"] == len(bins)
    assert len(meta["bin_edges"]) == len(bins) + 1
    assert sum(b["count"] for b in bins) == meta["observations"]
    for i, b in enumerate(bins):
        assert b["lower"] == meta["bin_edges"][i]
        assert b["upper"] == meta["bin_edges"][i + 1]
        assert b["lower"] <= b["upper"]
    # Backward compatibility: old distribution entries keep exactly bin/count.
    assert len(inspection["distribution"]) == len(bins)
    for old, new in zip(inspection["distribution"], bins):
        assert set(old.keys()) == {"bin", "count"}
        assert old["bin"] == new["label"]
        assert old["count"] == new["count"]
    assert inspection["missing_count"] > 0
    assert meta["missing_rows"] == inspection["missing_count"]
    assert meta["total_rows"] == inspection["row_count"]


def test_inspect_constant_and_categorical_metadata(client, dataset_id):
    constant = client.get(f"/api/v1/datasets/{dataset_id}/columns/constant_col/inspect").json()
    assert constant["quantiles"]["min"] == constant["quantiles"]["max"] == 7.0
    assert constant["distribution_metadata"]["bins"] == len(constant["distribution_bins"])
    assert sum(b["count"] for b in constant["distribution_bins"]) == constant["distribution_metadata"]["observations"]

    categorical = client.get(f"/api/v1/datasets/{dataset_id}/columns/high_cardinality_text/inspect").json()
    meta = categorical["distribution_metadata"]
    assert meta["kind"] == "categorical"
    assert meta["categories_shown"] == 12
    assert meta["truncated"] is True
    assert meta["categories_total"] == 160
    assert meta["other_count"] > 0
    assert len(categorical["distribution_bins"]) == 12
    assert all(b["lower"] is None and b["upper"] is None for b in categorical["distribution_bins"])


def test_inspect_single_row_and_all_null_columns_do_not_crash(client):
    one_row = pd.DataFrame({"only_num": [42.0], "only_text": ["alpha"], "all_null": [None]})
    ds = _upload(client, one_row, "one_row.csv", auto_analyze=False)
    num = client.get(f"/api/v1/datasets/{ds}/columns/only_num/inspect")
    assert num.status_code == 200
    assert num.json()["distribution_metadata"]["observations"] == 1
    assert num.json()["quantiles"]["std"] == 0.0
    text = client.get(f"/api/v1/datasets/{ds}/columns/only_text/inspect").json()
    assert text["distribution_metadata"]["kind"] == "categorical"
    nulls = client.get(f"/api/v1/datasets/{ds}/columns/all_null/inspect").json()
    assert nulls["distribution_bins"] == []
    assert nulls["quantiles"] == {}


def test_catalog_and_schema_endpoints(client, dataset_id):
    catalog = client.get(f"/api/v1/datasets/{dataset_id}/analytics/catalog")
    assert catalog.status_code == 200
    payload = catalog.json()
    assert payload["schema_version"] == "decisioniq.analytical.v1"
    ids = {entity["id"] for entity in payload["entities"]}
    expected = {
        "dataset_profile",
        "column_statistics",
        "missing_values",
        "quality_dimensions",
        "validation_findings",
        "correlations",
        "anomaly_summary",
        "temporal_analysis",
        "decision_sensitivity",
        "decision_allocation",
        "decision_trust",
        "ml_experiments",
    }
    assert ids == expected

    schema = client.get(f"/api/v1/datasets/{dataset_id}/analytics/schema").json()
    assert schema["schema_version"] == "decisioniq.analytical.v1"
    assert "AnalyticalRecord" in schema["models"]
    assert "AnalyticalTable" in schema["models"]
    assert "metric_id" in schema["models"]["AnalyticalRecord"]["properties"]


def test_canonical_entities_match_existing_engine_values(client, dataset_id):
    profiling = client.get(f"/api/v1/datasets/{dataset_id}/profiling").json()
    relationships = client.get(f"/api/v1/datasets/{dataset_id}/relationships").json()
    quality = client.get(f"/api/v1/datasets/{dataset_id}/quality").json()
    temporal = client.get(f"/api/v1/datasets/{dataset_id}/temporal").json()

    # Column statistics preserve exact engine values.
    col_stats = client.get(f"/api/v1/datasets/{dataset_id}/analytics/entities/column_statistics").json()
    table = AnalyticalTable.model_validate(col_stats)
    assert table.available is True
    stat_col = next(c for c in profiling["modules"]["statistical"]["result"]["columns"] if c["column_name"] == "quantity")
    mean_record = next(r for r in table.records if r.metric_id == "mean" and r.dimension_values.get("column") == "quantity")
    assert mean_record.metric_value == pytest.approx(stat_col["central_tendency"]["mean"])
    assert mean_record.sample_size == stat_col["valid_count"]
    outlier_col = next(c for c in profiling["modules"]["outliers"]["result"]["columns"] if c["column_name"] == "quantity")
    consensus = next(r for r in table.records if r.metric_id == "consensus_outlier_count" and r.dimension_values.get("column") == "quantity")
    assert consensus.metric_value == outlier_col["agreement"]["consensus_outlier_count"]
    assert consensus.statistical_method == "outlier_consensus"

    # Correlation values and significance match the relationship endpoint.
    corr = client.get(f"/api/v1/datasets/{dataset_id}/analytics/entities/correlations").json()
    corr_table = AnalyticalTable.model_validate(corr)
    pearson = next(
        r for r in relationships["base_relationships"]["numeric_relationships"]
        if r["method"] == "pearson" and r["column_a"] == "quantity" and r["column_b"] == "cost"
    )
    corr_record = next(
        r for r in corr_table.records
        if r.metric_id == "correlation_coefficient"
        and r.dimension_values.get("column_a") == "quantity"
        and r.dimension_values.get("column_b") == "cost"
        and r.dimension_values.get("method") == "pearson"
    )
    assert corr_record.metric_value == pytest.approx(pearson["coefficient"])
    assert corr_record.adjusted_p_value == pytest.approx(pearson["adjusted_p_value"])
    assert corr_record.statistically_significant == pearson["statistically_significant"]
    assert corr_record.p_value == pytest.approx(pearson["p_value"])
    assert corr_record.threshold == pytest.approx(relationships["base_relationships"]["settings"]["correlation_threshold"])

    # Quality dimension scores match the quality endpoint.
    q = client.get(f"/api/v1/datasets/{dataset_id}/analytics/entities/quality_dimensions").json()
    q_table = AnalyticalTable.model_validate(q)
    overall = next(r for r in q_table.records if r.metric_id == "overall_measured_quality_score")
    assert overall.metric_value == quality["overall_measured_quality_score"]
    for dim in quality["dimensions"]:
        rec = next(r for r in q_table.records if r.metric_id == "quality_dimension_score" and r.dimension_values.get("dimension") == dim["dimension"])
        assert rec.metric_value == dim["score"]
        assert rec.status == dim["status"]

    # Temporal series records preserve timestamps and values.
    t = client.get(f"/api/v1/datasets/{dataset_id}/analytics/entities/temporal_analysis").json()
    t_table = AnalyticalTable.model_validate(t)
    assert t_table.available is (temporal.get("status") == "completed")
    if t_table.available:
        observed = [r for r in t_table.records if r.metric_id == "observed_value"]
        assert [r.timestamp for r in observed] == [p["timestamp"] for p in temporal["series"]]
        assert [r.metric_value for r in observed] == [p["value"] for p in temporal["series"]]
        rolling = [r for r in t_table.records if r.metric_id == "rolling_mean"]
        assert [r.metric_value for r in rolling] == [p["rolling_mean"] for p in temporal["series"]]


def test_decision_ml_validation_anomaly_and_missing_exports(client, dataset_id):
    # Unavailable artifacts are honest, not fabricated.
    before = client.get(f"/api/v1/datasets/{dataset_id}/analytics/entities/decision_sensitivity").json()
    assert before["available"] is False
    assert before["records"] == []
    assert "Run a decision simulation" in before["reason"]

    sim = client.post(
        f"/api/v1/datasets/{dataset_id}/decision/simulate",
        json={"demand_change_pct": 10, "price_change_pct": 2, "cost_change_pct": 5, "return_reduction_pct": 15, "budget_limit": 100000},
    ).json()
    assert sim["status"] == "completed"
    sens = client.get(f"/api/v1/datasets/{dataset_id}/analytics/entities/decision_sensitivity").json()
    s_table = AnalyticalTable.model_validate(sens)
    assert s_table.available is True
    for lever in sim["sensitivity_tornado"]:
        rec = next(r for r in s_table.records if r.metric_id == "sensitivity_swing" and r.dimension_values.get("lever") == lever["lever"])
        assert rec.metric_value == pytest.approx(lever["swing"])
        assert rec.baseline_value == pytest.approx(lever["low_minus_10pp"])
        assert rec.observed_value == pytest.approx(lever["high_plus_10pp"])
    prob = next(r for r in s_table.records if r.metric_id == "prob_beat_baseline_pct")
    assert prob.metric_value == pytest.approx(sim["uncertainty_monte_carlo"]["prob_beat_baseline_pct"])
    assert prob.sample_size == sim["uncertainty_monte_carlo"]["trials"]

    opt = client.post(f"/api/v1/datasets/{dataset_id}/decision/optimize", json={"total_budget": 50000}).json()
    assert opt["status"] == "completed"
    alloc = AnalyticalTable.model_validate(client.get(f"/api/v1/datasets/{dataset_id}/analytics/entities/decision_allocation").json())
    assert alloc.available is True
    for row in opt["allocations"]:
        rec = next(r for r in alloc.records if r.metric_id == "recommended_budget" and r.dimension_values.get("segment") == row["segment"])
        assert rec.metric_value == pytest.approx(row["recommended_budget"])
        assert rec.baseline_value == pytest.approx(row["baseline_equal_budget"])

    trust_payload = client.get(f"/api/v1/datasets/{dataset_id}/decision/trust").json()
    trust_table = AnalyticalTable.model_validate(client.get(f"/api/v1/datasets/{dataset_id}/analytics/entities/decision_trust").json())
    stability = next(r for r in trust_table.records if r.metric_id == "recommendation_stability_score")
    assert stability.metric_value == pytest.approx(trust_payload["recommendation_stability_score"])
    for test in trust_payload["perturbation_tests"]:
        rec = next(r for r in trust_table.records if r.metric_id == "perturbation_metric_shift" and r.dimension_values.get("perturbation") == test["perturbation"])
        assert rec.metric_value == pytest.approx(test["metric_shift_pct"])
        assert rec.threshold == 5.0
        assert rec.status == ("stable" if test["stable"] else "sensitive")

    missing = AnalyticalTable.model_validate(client.get(f"/api/v1/datasets/{dataset_id}/analytics/entities/missing_values").json())
    assert any(r.metric_id == "column_missing_count" and r.dimension_values.get("column") == "region" and r.metric_value > 0 for r in missing.records)

    anomalies = client.get(f"/api/v1/datasets/{dataset_id}/anomalies").json()
    anomaly_table = AnalyticalTable.model_validate(client.get(f"/api/v1/datasets/{dataset_id}/analytics/entities/anomaly_summary").json())
    consensus = next(r for r in anomaly_table.records if r.metric_id == "consensus_flagged_2plus")
    assert consensus.metric_value == anomalies["method_comparison"]["consensus_flagged_2plus"]
    assert anomaly_table.metadata["raw_feature_values_excluded"] is True
    assert all("feature_values" not in record.dimension_values for record in anomaly_table.records)

    validation = client.get(f"/api/v1/datasets/{dataset_id}/validation").json()
    v_table = AnalyticalTable.model_validate(client.get(f"/api/v1/datasets/{dataset_id}/analytics/entities/validation_findings").json())
    assert any(r.metric_id == "schema_affected_rows" for r in v_table.records)
    assert any(r.metric_id == "constraint_affected_rows" for r in v_table.records)
    for issue in validation["business_rules"].get("issues") or []:
        rec = next(r for r in v_table.records if r.metric_id == "business_rule_affected_rows" and r.dimension_values.get("rule_id") == issue["rule_id"])
        assert rec.metric_value == issue["affected_rows"]

    ml = client.post(f"/api/v1/datasets/{dataset_id}/ml/train", json={"target_column": "target"}).json()
    assert ml["status"] == "completed"
    exp_table = AnalyticalTable.model_validate(client.get(f"/api/v1/datasets/{dataset_id}/analytics/entities/ml_experiments").json())
    assert exp_table.available is True
    best = next(e for e in ml["leaderboard"] if e["model_name"] == ml["best_model"])
    score_rec = next(
        r for r in exp_table.records
        if r.metric_id == "model_selection_score" and r.dimension_values.get("model_name") == ml["best_model"] and r.dimension_values.get("is_best") is True
    )
    assert score_rec.metric_value == pytest.approx(best["selection_score"])


def test_csv_and_json_exports_are_consistent(client, dataset_id):
    json_resp = client.get(f"/api/v1/datasets/{dataset_id}/analytics/entities/quality_dimensions")
    assert json_resp.status_code == 200
    table = AnalyticalTable.model_validate(json_resp.json())
    csv_resp = client.get(f"/api/v1/datasets/{dataset_id}/analytics/entities/quality_dimensions?format=csv")
    assert csv_resp.status_code == 200
    assert csv_resp.headers["content-type"].startswith("text/csv")
    assert "attachment" in csv_resp.headers["content-disposition"]
    rows = list(csv.DictReader(io.StringIO(csv_resp.text)))
    assert len(rows) == len(table.records)
    parsed = [AnalyticalRecord.model_validate(r) for r in json_resp.json()["records"]]
    flat = [flatten_record(r) for r in parsed]
    assert [r["metric_id"] for r in rows] == [r["metric_id"] for r in flat]
    assert rows[0]["schema_version"] == "decisioniq.analytical.v1"
    for key, value in flat[0].items():
        if key.startswith("dim_"):
            assert rows[0][key] == str(value)
    assert rows[0]["source_endpoint"].endswith("/analytics/entities/quality_dimensions")


def test_csv_formula_injection_guard_and_export_errors(client, dataset_id):
    record = AnalyticalRecord(
        dataset_id="ds_x",
        analysis_id="a1",
        metric_id="note_metric",
        metric_value=1.0,
        dimension_values={"column": "=HYPERLINK(\"http://example.invalid\")"},
        source=SourceInfo(endpoint="/test"),
        sampling=SamplingMetadata(sampled=True, method="stride", sample_size=10, population_size=100),
    )
    table = AnalyticalTable(
        entity="test",
        title="Test",
        description="Test table",
        dataset_id="ds_x",
        analysis_id="a1",
        records=[record],
        source=SourceInfo(endpoint="/test"),
    )
    csv_text = table_to_csv(table)
    assert "'=HYPERLINK" in csv_text
    assert not csv_text.startswith("=HYPERLINK")

    assert client.get(f"/api/v1/datasets/{dataset_id}/analytics/entities/does_not_exist").status_code == 404
    assert client.get(f"/api/v1/datasets/{dataset_id}/analytics/entities/quality_dimensions?format=xlsx").status_code == 422
    assert client.get("/api/v1/datasets/ds_missing/analytics/catalog").status_code == 404
    assert client.get("/api/v1/datasets/ds_missing/analytics/entities/column_statistics").status_code == 404


def test_analytical_record_schema_rejects_malformed_payload():
    with pytest.raises(Exception):
        AnalyticalRecord(dataset_id="ds_x", analysis_id="a1", metric_id="m", source={"endpoint": "/x"}, unknown_field=1)
    with pytest.raises(Exception):
        AnalyticalRecord(dataset_id="ds_x", analysis_id="a1", source={"endpoint": "/x"})

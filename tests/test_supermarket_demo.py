import time

import pandas as pd
from fastapi.testclient import TestClient

from decisioniq.api.main import create_app
from decisioniq.utils.config import PROJECT_ROOT


def test_supermarket_demo_loads_all_transactions_with_matching_retail_contract(tmp_path):
    source = pd.read_parquet(PROJECT_ROOT / "data" / "demo" / "retail_supermarket.parquet")
    assert source.shape == (50783, 11)
    assert source.id.is_unique
    assert source.customer_id.str.startswith("CUSTOMER").all()
    client = TestClient(create_app(db_path=tmp_path / "demo.db", processed_dir=tmp_path / "processed"))
    res = client.post("/api/v1/datasets/demo/retail?background=true")
    assert res.status_code == 201, res.text
    job = res.json()["analysis_job"]
    repeated = client.post("/api/v1/datasets/demo/retail?background=true").json()
    assert repeated["analysis_job"]["job_id"] == job["job_id"]
    deadline = time.monotonic() + 120
    while job["status"] in {"pending", "running"} and time.monotonic() < deadline:
        time.sleep(0.2)
        job = client.get(f"/api/v1/jobs/{job['job_id']}").json()
    assert job["status"] == "completed", job
    ds = res.json()["dataset"]
    assert ds["id"] == "ds_demo_retail_supermarket_v1"
    assert ds["row_count"] == 50783 and ds["column_count"] == 11
    assert ds["industry"] == "retail" and ds["is_demo"]
    ds_id = ds["id"]
    contract = client.get(f"/api/v1/datasets/{ds_id}/contract").json()
    assert contract["contract"]["name"] == "Supermarket Transactions"
    assert "timestamp" in contract["contract"]["columns"]
    assert "Invoice" not in contract["contract"]["columns"]
    assert {r["id"] for r in contract["rule_set"]["rules"]} == {"SUP001", "SUP002", "SUP003"}
    validation = client.get(f"/api/v1/datasets/{ds_id}/validation").json()
    assert validation["schema"]["status"] == "passed"
    business = client.get(f"/api/v1/datasets/{ds_id}/business").json()
    kpis = {k["id"]: k for k in business["kpis"]}
    assert abs(kpis["ret_sales"]["value"] - source.total_amount.sum()) < 0.01
    assert kpis["ret_gross_margin"]["status"] == "not_applicable"
    assert kpis["ret_cancellation_rate"]["status"] == "not_applicable"
    simulation = client.post(f"/api/v1/datasets/{ds_id}/decision/simulate", json={"demand_change_pct": 10}).json()
    assert simulation["scenario_type"] == "supermarket_demand_price"
    assert simulation["status"] == "completed"
    assert client.post("/api/v1/datasets/demo/retail").json()["dataset"]["id"] == ds_id

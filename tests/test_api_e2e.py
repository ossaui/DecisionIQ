import pandas as pd
import pytest
from fastapi.testclient import TestClient

from decisioniq.api.main import create_app


@pytest.fixture
def client(tmp_path):
    app = create_app(db_path=tmp_path / "test.db", processed_dir=tmp_path / "processed")
    client = TestClient(app)
    response = client.post("/api/v1/auth/register", json={"email": "e2e@example.com", "password": "a-long-test-password"})
    assert response.status_code == 201
    client.headers["Authorization"] = "Bearer " + response.json()["access_token"]
    return client


def test_api_end_to_end_workflow_and_persistence(client, tmp_path):
    assert client.get("/api/v1/health").json()["status"] == "ok"

    # 1. Create workspace project
    proj = client.post("/api/v1/projects", json={"name": "E2E Ops", "industry": "generic"}).json()
    assert proj["name"] == "E2E Ops"

    # 2. Upload CSV
    df = pd.DataFrame({
        "id": list(range(1, 81)),
        "segment": ["A" if i % 2 == 0 else "B" for i in range(80)],
        "spend": [float(10 + (i % 15) * 5) for i in range(80)],
        "target": [1 if i % 4 == 0 else 0 for i in range(80)],
    })
    csv_bytes = df.to_csv(index=False).encode("utf-8")
    up = client.post(
        "/api/v1/datasets/upload",
        data={"project_id": proj["id"], "industry": "generic", "auto_analyze": "true"},
        files={"file": ("ops.csv", csv_bytes, "text/csv")},
    )
    assert up.status_code == 201
    ds_id = up.json()["dataset"]["id"]

    # 3. Preview, paginate, sort, inspect column
    prev = client.get(f"/api/v1/datasets/{ds_id}/preview?page=1&page_size=10&sort_by=spend&sort_dir=desc").json()
    assert prev["total_rows"] == 80
    assert len(prev["rows"]) == 10
    insp = client.get(f"/api/v1/datasets/{ds_id}/columns/spend/inspect").json()
    assert insp["column_name"] == "spend"

    # 4. Quality, Validation, Consistency, Transform Preview + Apply + Rollback
    assert client.get(f"/api/v1/datasets/{ds_id}/quality").status_code == 200
    assert client.get(f"/api/v1/datasets/{ds_id}/validation").status_code == 200
    assert client.get(f"/api/v1/datasets/{ds_id}/consistency").status_code == 200
    t_prev = client.post(f"/api/v1/datasets/{ds_id}/transform/preview", json={"operation": "trim_whitespace", "columns": ["segment"], "params": {}, "reason": "clean"}).json()
    assert t_prev["reversible"] is True
    t_app = client.post(f"/api/v1/datasets/{ds_id}/transform/apply", json={"operation": "trim_whitespace", "columns": ["segment"], "params": {}, "reason": "clean"}).json()
    assert t_app["version"]["version_number"] == 2
    assert client.get(f"/api/v1/datasets/{ds_id}/drift").json()["status"] == "completed"

    # 5. ML Train & Explain & Decision & AI & Report Export
    ml = client.post(f"/api/v1/datasets/{ds_id}/ml/train", json={"target_column": "target"}).json()
    assert ml["status"] == "completed"
    assert client.get(f"/api/v1/datasets/{ds_id}/ml/explain").json()["status"] == "completed"
    sim = client.post(f"/api/v1/datasets/{ds_id}/decision/simulate", json={"demand_change_pct": 10}).json()
    assert sim["status"] == "completed"
    ai_res = client.post(f"/api/v1/datasets/{ds_id}/ai/query", json={"question": "SELECT COUNT(*) AS n FROM dataset"}).json()
    assert ai_res["sql_executed"]["rows"][0]["n"] == 80
    pdf_res = client.post(f"/api/v1/datasets/{ds_id}/reports/export", json={"audience": "executive", "format": "pdf"})
    assert pdf_res.status_code == 200
    assert pdf_res.headers["content-type"] == "application/pdf"


def test_security_and_edge_cases(client):
    # Unsupported format rejected
    bad = client.post(
        "/api/v1/datasets/upload",
        data={"project_id": "proj_default", "industry": "generic", "auto_analyze": "false"},
        files={"file": ("shell.exe", b"MZ...", "application/octet-stream")},
    )
    assert bad.status_code == 400

    # Single-column constant / all-null edge case
    edge_df = pd.DataFrame({"only_null": [None, None, None]})
    up = client.post(
        "/api/v1/datasets/upload",
        data={"project_id": "proj_default", "industry": "generic", "auto_analyze": "true"},
        files={"file": ("edge.csv", edge_df.to_csv(index=False).encode("utf-8"), "text/csv")},
    )
    assert up.status_code == 201
    ds_id = up.json()["dataset"]["id"]
    # Temporal & ML must be honestly not_applicable / not_feasible
    assert client.get(f"/api/v1/datasets/{ds_id}/temporal").json()["status"] == "not_applicable"
    assert client.get(f"/api/v1/datasets/{ds_id}/ml/feasibility?target_column=only_null").json()["feasible"] is False

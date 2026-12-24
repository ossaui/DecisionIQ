"""Opt-in integration against a disposable PostgreSQL database (CI service)."""
import os
import uuid
import pytest
from fastapi.testclient import TestClient
from decisioniq.api.main import create_app


@pytest.mark.skipif(not os.getenv("TEST_POSTGRES_URL"), reason="Requires disposable PostgreSQL integration database")
def test_postgres_account_persistence(monkeypatch, tmp_path):
    monkeypatch.setenv("DATABASE_URL", os.environ["TEST_POSTGRES_URL"])
    secret = "postgres-test-only-" + "x" * 48
    app = create_app(processed_dir=tmp_path / "first", jwt_secret=secret)
    uid = uuid.uuid4().hex
    creds = {"email": f"{uid}@example.com", "password": "a-long-test-password"}
    a = TestClient(app)
    reg = a.post("/api/v1/auth/register", json=creds)
    assert reg.status_code == 201, reg.text
    a.headers["Authorization"] = "Bearer " + reg.json()["access_token"]
    data = {"auto_analyze": "false"}
    files = {"file": ("tiny.csv", b"id,amount\n1,100\n2,200\n", "text/csv")}
    uploaded = a.post("/api/v1/datasets/upload", data=data, files=files)
    assert uploaded.status_code == 201, uploaded.text
    dataset_id = uploaded.json()["dataset"]["id"]
    assert a.post("/api/v1/datasets/upload", data=data, files=files).status_code == 409
    b = TestClient(app)
    assert b.get(f"/api/v1/datasets/{dataset_id}/preview").status_code == 401
    restarted = TestClient(create_app(processed_dir=tmp_path / "after-restart", jwt_secret=secret))
    login = restarted.post("/api/v1/auth/login", json=creds)
    assert login.status_code == 200, login.text
    restarted.headers["Authorization"] = "Bearer " + login.json()["access_token"]
    assert restarted.get(f"/api/v1/datasets/{dataset_id}/preview").json()["total_rows"] == 2
    assert restarted.delete(f"/api/v1/datasets/{dataset_id}").status_code == 200
    reupload = restarted.post("/api/v1/datasets/upload", data=data, files=files)
    assert reupload.status_code == 201
    restarted.delete(f"/api/v1/datasets/{reupload.json()['dataset']['id']}")

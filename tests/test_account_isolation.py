"""Authentication, durable data, resource ownership and duplicate isolation."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import sqlite3

import pandas as pd
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from decisioniq.api.main import create_app
from decisioniq.ai.analyst import AIAnalystEngine
from decisioniq.storage.store import WorkspaceStore, UserRecord, DatasetRecord

SECRET = "test-secret-only-" + "x" * 48
CSV = b"id,amount\n1,500\n2,700\n3,900\n"
PASSWORD = "this-is-a-test-password"


def account(app, email):
    client = TestClient(app)
    r = client.post("/api/v1/auth/register", json={"email": email, "password": PASSWORD})
    assert r.status_code == 201, r.text
    client.headers["Authorization"] = "Bearer " + r.json()["access_token"]
    return client


def upload(client, name="sample.csv", body=CSV, project="proj_default"):
    return client.post("/api/v1/datasets/upload", data={"auto_analyze": "false", "project_id": project},
                       files={"file": (name, body, "text/csv")})


@pytest.fixture
def app(tmp_path):
    return create_app(tmp_path / "accounts.db", tmp_path / "processed", jwt_secret=SECRET)


def test_auth_account_session_and_hashed_password(app, tmp_path):
    guest = TestClient(app)
    assert guest.get("/api/v1/health").status_code == 200
    assert guest.get("/api/v1/auth/me").status_code == 401
    assert upload(guest).status_code == 401
    assert guest.post("/api/v1/projects", json={"name": "guest"}).status_code == 401
    short = guest.post("/api/v1/auth/register", json={"email": "a@example.com", "password": "short"})
    assert short.status_code == 400
    a = account(app, "  Alice@Example.com  ")
    assert a.get("/api/v1/auth/me").json()["email"] == "alice@example.com"
    store = WorkspaceStore(tmp_path / "accounts.db", tmp_path / "other")
    with store.SessionLocal() as s:
        saved = s.scalar(select(UserRecord))
        assert saved.password_hash.startswith("$argon2id$")
        assert PASSWORD not in saved.password_hash
    assert guest.post("/api/v1/auth/login", json={"email": "alice@example.com", "password": "wrong"}).status_code == 401
    assert guest.post("/api/v1/auth/register", json={"email": "ALICE@example.com", "password": PASSWORD}).status_code == 409
    original = a.headers["Authorization"]
    assert a.post("/api/v1/auth/logout").status_code == 204
    assert a.get("/api/v1/auth/me").status_code == 401
    assert guest.get("/api/v1/datasets", headers={"Authorization": original}).status_code == 401
    result = guest.post("/api/v1/auth/login", json={"email": "Alice@example.com", "password": PASSWORD})
    assert result.status_code == 200
    assert result.headers["cache-control"] == "no-store"
    assert guest.get("/api/v1/auth/me", headers={"Authorization": "Bearer malformed"}).status_code == 401


def test_duplicate_per_user_and_reupload(app):
    a, b = account(app, "alice@example.com"), account(app, "bob@example.com")
    first = upload(a).json()["dataset"]
    dup = upload(a, "renamed.csv")
    assert dup.status_code == 409
    assert dup.json()["detail"]["dataset_id"] == first["id"]
    assert dup.json()["detail"]["code"] == "duplicate_dataset"
    second = upload(b)
    assert second.status_code == 201
    assert second.json()["dataset"]["id"] != first["id"]
    assert a.delete("/api/v1/datasets/" + first["id"]).status_code == 200
    assert upload(a).status_code == 201
    assert b.get("/api/v1/datasets/" + second.json()["dataset"]["id"]).status_code == 200


def test_all_dataset_routes_are_owner_scoped(app):
    a, b, guest = account(app, "alice@example.com"), account(app, "bob@example.com"), TestClient(app)
    da = upload(a).json()["dataset"]
    db = upload(b, body=b"id,secret\n1,bob-private\n2,secret\n").json()["dataset"]
    assert {x["id"] for x in a.get("/api/v1/datasets").json()} == {da["id"]}
    assert {x["id"] for x in b.get("/api/v1/datasets").json()} == {db["id"]}
    assert guest.get("/api/v1/datasets").json() == []
    assert b.get("/api/v1/datasets", params={"project_id": da["project_id"]}).json() == []
    assert upload(b, project=da["project_id"]).status_code == 404
    assert da["project_id"] not in {x["id"] for x in b.get("/api/v1/projects").json()}
    # Enumerate actual registered dataset routes, so new endpoints cannot accidentally bypass the guard.
    for route in app.routes:
        path = getattr(route, "path", "")
        if "{dataset_id}" not in path:
            continue
        target = path.replace("{dataset_id}", da["id"]).replace("{version_id}", da["active_version_id"]).replace("{column_name}", "id")
        for method in route.methods:
            assert b.request(method, target, json={}).status_code == 404, (method, target)
            assert guest.request(method, target, json={}).status_code == 401, (method, target)
    # A caller cannot smuggle another account's version into a permitted dataset route.
    own_path = "/api/v1/datasets/" + da["id"]
    assert a.get(own_path + "/preview", params={"version_id": db["active_version_id"]}).status_code == 404
    assert a.get(own_path + "/drift", params={"baseline_version_id": db["active_version_id"]}).status_code == 404
    assert a.post(own_path + "/versions/" + db["active_version_id"] + "/rollback").status_code == 404
    assert a.get(own_path + "/preview").status_code == 200


def test_persistence_without_snapshot_files_and_deleted_data(app, tmp_path):
    a = account(app, "alice@example.com")
    dataset = upload(a).json()["dataset"]
    app2 = create_app(tmp_path / "accounts.db", tmp_path / "different-processed", jwt_secret=SECRET)
    restarted = TestClient(app2, headers={"Authorization": a.headers["Authorization"]})
    ds_url = "/api/v1/datasets/" + dataset["id"]
    assert restarted.get(ds_url + "/preview").json()["total_rows"] == 3
    store = WorkspaceStore(tmp_path / "accounts.db", tmp_path / "different-processed")
    with store.SessionLocal() as s:
        assert s.get(DatasetRecord, dataset["id"]).raw_data == CSV
    assert restarted.delete(ds_url).status_code == 200
    with store.SessionLocal() as s:
        assert s.get(DatasetRecord, dataset["id"]) is None
    assert restarted.get(ds_url).status_code == 404


def test_public_demo_read_only(app):
    guest = TestClient(app)
    demo = guest.post("/api/v1/datasets/demo/synthetic?run_pipeline=false")
    assert demo.status_code == 201, demo.text
    ds = demo.json()["dataset"]
    path = "/api/v1/datasets/" + ds["id"]
    assert guest.get(path + "/preview").status_code == 200
    assert guest.get(path + "/quality").status_code == 200
    assert guest.delete(path).status_code == 403
    assert guest.patch(path + "/industry?industry=retail").status_code == 403
    assert guest.post(path + "/transform/apply", json={}).status_code == 403
    assert guest.post(path + "/views", json={"name": "poison", "page": "overview", "state": {}}).status_code == 403
    a = account(app, "alice@example.com")
    assert a.delete(path).status_code == 403
    assert ds["id"] in {d["id"] for d in a.get("/api/v1/datasets").json()}


def test_concurrent_duplicate_constraint(app):
    a = account(app, "alice@example.com")
    # Warm the user's default project; two requests race on the same unique DB key.
    a.get("/api/v1/projects")
    def attempt(i):
        c = TestClient(app, headers={"Authorization": a.headers["Authorization"]})
        return upload(c, f"race-{i}.csv").status_code
    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(attempt, range(2))) == [201, 409]


def test_ai_sql_cannot_read_files(tmp_path):
    file = tmp_path / "private.csv"
    file.write_text("secret\nnot-visible\n")
    df = pd.DataFrame({"id": [1]})
    assert AIAnalystEngine.run_readonly_sql(df, "SELECT COUNT(*) AS n FROM dataset")["rows"] == [{"n": 1}]
    with pytest.raises(Exception):
        AIAnalystEngine.run_readonly_sql(df, f"SELECT * FROM '{file}'")


def test_legacy_unowned_data_is_quarantined(tmp_path):
    # Simulate a pre-auth schema, excluding new columns.
    db_path = tmp_path / "legacy.db"
    with sqlite3.connect(db_path) as conn:
        conn.execute("CREATE TABLE projects (id VARCHAR(64) PRIMARY KEY, name VARCHAR(200) NOT NULL, industry VARCHAR(64) NOT NULL, description TEXT, is_demo BOOLEAN NOT NULL, created_at VARCHAR(64) NOT NULL)")
        conn.execute("CREATE TABLE datasets (id VARCHAR(64) PRIMARY KEY, project_id VARCHAR(64) NOT NULL, name VARCHAR(255) NOT NULL, industry VARCHAR(64) NOT NULL, is_demo BOOLEAN NOT NULL, active_version_id VARCHAR(64), raw_path TEXT, file_hash VARCHAR(128), created_at VARCHAR(64) NOT NULL)")
        conn.execute("INSERT INTO projects VALUES ('proj_default','old','generic','',0,'2025')")
        conn.execute("INSERT INTO datasets VALUES ('ds_legacy','proj_default','old.csv','generic',0,NULL,NULL,'abc','2025')")
    app = create_app(db_path, tmp_path / "processed", jwt_secret=SECRET)
    a = account(app, "alice@example.com")
    assert a.get("/api/v1/datasets").json() == []
    assert a.get("/api/v1/datasets/ds_legacy").status_code == 404
    assert upload(a).status_code == 201


def test_analysis_jobs_do_not_leak_between_accounts(app):
    a, b, guest = account(app, "alice@example.com"), account(app, "bob@example.com"), TestClient(app)
    dataset = upload(a).json()["dataset"]
    job = a.post(f"/api/v1/datasets/{dataset['id']}/analyze?background=true").json()
    job_id = job["job_id"]
    assert a.get(f"/api/v1/jobs/{job_id}").status_code == 200
    assert b.get(f"/api/v1/jobs/{job_id}").status_code == 404
    assert guest.get(f"/api/v1/jobs/{job_id}").status_code == 404
    assert b.post(f"/api/v1/jobs/{job_id}/cancel").status_code == 404
    assert job_id not in {j["job_id"] for j in b.get("/api/v1/jobs").json()}
    assert a.post(f"/api/v1/jobs/{job_id}/cancel").status_code == 200
    assert a.delete(f"/api/v1/datasets/{dataset['id']}").status_code == 200
    assert a.get(f"/api/v1/jobs/{job_id}").status_code == 404


def test_cors_allows_bearer_from_configured_frontend(tmp_path, monkeypatch):
    monkeypatch.setenv("DECISIONIQ_CORS_ORIGINS", "https://decisioniq.amplify.app")
    app = create_app(tmp_path / "cors.db", tmp_path / "processed", jwt_secret=SECRET)
    client = TestClient(app)
    headers = {"Origin": "https://decisioniq.amplify.app", "Access-Control-Request-Method": "POST",
               "Access-Control-Request-Headers": "authorization,content-type"}
    res = client.options("/api/v1/datasets/upload", headers=headers)
    assert res.status_code == 200
    assert res.headers["access-control-allow-origin"] == headers["Origin"]
    assert "authorization" in res.headers["access-control-allow-headers"].lower()
    assert "access-control-allow-credentials" not in res.headers
    headers["Origin"] = "https://untrusted.example"
    assert client.options("/api/v1/datasets/upload", headers=headers).status_code == 400

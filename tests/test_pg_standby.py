"""Uses two disposable databases created on an explicitly supplied local test cluster."""
import os
import uuid

import pytest
from sqlalchemy import create_engine
from sqlalchemy.exc import DBAPIError
from sqlalchemy.pool import NullPool

from decisioniq.storage import standby


@pytest.fixture
def pair():
    url = os.getenv("DECISIONIQ_TEST_PG_ADMIN")
    if not url:
        pytest.skip("requires local PostgreSQL with CREATEDB")
    admin = create_engine(url, isolation_level="AUTOCOMMIT", poolclass=NullPool)
    assert admin.url.host in ("localhost", "127.0.0.1")
    with admin.connect() as conn:
        engines = []
        try:
            for _ in range(2):
                name = "test_" + uuid.uuid4().hex
                conn.exec_driver_sql(f"CREATE DATABASE {name}")
                engines.append(create_engine(admin.url.set(database=name), poolclass=NullPool))
            src, dst = engines
            standby.Base.metadata.create_all(src)
            with src.begin() as s:
                s.exec_driver_sql("INSERT INTO users VALUES ('u','test@example.org','hash','now')")
                s.exec_driver_sql("INSERT INTO auth_sessions VALUES ('a','u',100)")
                s.exec_driver_sql("INSERT INTO projects VALUES ('p','u','test','generic',NULL,false,'now')")
                s.exec_driver_sql("""INSERT INTO datasets
                    (id,user_id,project_id,name,industry,is_demo,created_at,raw_data)
                    VALUES ('d','u','p','data','generic',false,'now',decode('00ff','hex'))""")
                s.exec_driver_sql("""INSERT INTO dataset_versions
                    (id,dataset_id,version_number,parquet_path,parquet_data,row_count,column_count,schema_fingerprint,created_at)
                    VALUES ('v','d',1,'x',decode(repeat('ff',500000),'hex'),1,1,'abc','now')""")
                s.exec_driver_sql("""INSERT INTO workspace_artifacts
                    (id,dataset_id,kind,name,payload_json,created_at)
                    VALUES ('w','d','test','data','{}','now')""")
            yield src, dst
        finally:
            for engine in engines:
                conn.exec_driver_sql(f"DROP DATABASE {engine.url.database}")


def test_mirror_and_promote(pair):
    src, dst = pair
    assert not standby.snapshot(src, dst)
    with src.connect() as s, dst.connect() as d:
        assert standby._manifest(s) == standby._manifest(d)
        assert d.exec_driver_sql("SELECT raw_data FROM datasets").scalar_one() == b"\x00\xff"
    with src.begin() as s:
        s.exec_driver_sql("DELETE FROM auth_sessions")
        s.exec_driver_sql("UPDATE users SET email='new@example.org'")
    assert not standby.snapshot(src, dst)
    with dst.connect() as d:
        assert d.exec_driver_sql("SELECT count(*) FROM auth_sessions").scalar_one() == 0
        assert d.exec_driver_sql("SELECT email FROM users").scalar_one() == "new@example.org"
    assert standby.snapshot(src, dst, promote=True)
    with pytest.raises(DBAPIError, match="retired"), src.begin() as s:
        s.exec_driver_sql("DELETE FROM users")
    with dst.begin() as d:
        d.exec_driver_sql("UPDATE users SET email='after@example.org'")
    assert standby.snapshot(src, dst)
    assert standby.snapshot(src, dst, promote=True)
    with dst.connect() as d:
        assert d.exec_driver_sql("SELECT email FROM users").scalar_one() == "after@example.org"


def test_rollback(pair, monkeypatch):
    src, dst = pair
    standby.snapshot(src, dst)
    with src.begin() as s:
        s.exec_driver_sql("DELETE FROM auth_sessions")
    transfer = standby._transfer

    def fail(*args):
        transfer(*args)
        raise RuntimeError("test failure")

    monkeypatch.setattr(standby, "_transfer", fail)
    with pytest.raises(RuntimeError, match="test failure"):
        standby.snapshot(src, dst, promote=True)
    with dst.connect() as d:
        assert d.exec_driver_sql("SELECT count(*) FROM auth_sessions").scalar_one() == 1
    with src.begin() as s:
        s.exec_driver_sql("UPDATE users SET email='still@example.org'")


def test_stop_on_drift(pair):
    src, dst = pair
    standby.snapshot(src, dst)
    with dst.begin() as d:
        d.exec_driver_sql("DELETE FROM auth_sessions")
    with pytest.raises(RuntimeError, match="independently"):
        standby.snapshot(src, dst)


def test_refuse_unmanaged_tables(pair):
    src, dst = pair
    standby.Base.metadata.create_all(dst)
    with pytest.raises(RuntimeError, match="populated"):
        standby.snapshot(src, dst)


def test_local_default(monkeypatch):
    monkeypatch.delenv("DECISIONIQ_NEON_MODE", raising=False)
    assert standby.configure() is None
    with pytest.raises(ValueError):
        standby._engines("postgresql://localhost/a", "postgresql://localhost/a")


def test_lifespan(monkeypatch):
    import asyncio
    import threading
    done = threading.Event()
    monkeypatch.setenv("DECISIONIQ_NEON_MODE", "mirror")
    monkeypatch.setattr(standby, "run", lambda: done.set())

    async def startup():
        async with standby.configure()(None):
            assert await asyncio.to_thread(done.wait, 3)

    asyncio.run(startup())


def test_promotion_gate(monkeypatch):
    monkeypatch.setenv("DECISIONIQ_NEON_MODE", "promote")
    monkeypatch.setenv("DATABASE_URL", "source")
    monkeypatch.setenv("DECISIONIQ_NEON_URL", "target")
    monkeypatch.setattr(standby, "run", lambda promote: False)
    with pytest.raises(RuntimeError, match="promotion incomplete"):
        standby.configure()
    assert os.environ["DATABASE_URL"] == "source"
    monkeypatch.setattr(standby, "run", lambda promote: True)
    standby.configure()
    assert os.environ["DATABASE_URL"] == "target"


def test_connection_diagnostics(monkeypatch):
    from types import SimpleNamespace
    monkeypatch.setattr(standby.ssl, "get_default_verify_paths",
                        lambda: SimpleNamespace(cafile="/etc/ssl/certs/ca-certificates.crt"))
    src, dst = standby._engines("postgresql://localhost/app",
        "postgresql://example.neon.tech/app?sslmode=verify-full&sslrootcert=system")
    assert dst.url.query["sslrootcert"] == "/etc/ssl/certs/ca-certificates.crt"
    assert dst.url.query["sslmode"] == "verify-full"
    assert src.url.query["sslmode"] == "require"
    assert standby._connection_failure(Exception("private path: certificate verify failed")) == "certificate"
    assert standby._connection_failure(Exception("private path")) == "other"

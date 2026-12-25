"""One-way PostgreSQL snapshots and explicit, fenced promotion for DecisionIQ."""
import hashlib
import json
from contextlib import asynccontextmanager
import logging
import os
import ssl
from threading import Event, Thread

from sqlalchemy import create_engine, event, inspect, text
from sqlalchemy.engine import make_url
from sqlalchemy.pool import NullPool

from .store import Base

log = logging.getLogger("uvicorn.error")
TABLES = tuple(Base.metadata.sorted_tables)
LOCK = 18461317
STATE = "decisioniq_standby"


def _url(value):
    url = make_url(value)
    if url.drivername not in {"postgres", "postgresql", "postgresql+psycopg"} or not url.host or not url.database:
        raise ValueError("PostgreSQL connection required")
    return url.set(drivername="postgresql+psycopg")


def _connection_failure(error):
    # libpq messages may include credentials, server names and private paths.
    detail = str(error).lower()
    for pattern, category in (
        ("certificate verify failed", "certificate"),
        ("root certificate", "ca-file"),
        ("password authentication failed", "authentication"),
        ("does not support ssl", "tls-unsupported"),
        ("channel binding", "channel-binding"),
        ("does not match host", "hostname"),
        ("name resolution", "dns"),
        ("translate host", "dns"),
        ("timeout", "timeout"),
        ("refused", "refused"),
        ("ssl error", "tls"),
        ("connection is insecure", "insecure"),
        ("endpoint", "endpoint"),
    ):
        if pattern in detail:
            return category
    return "other"


def _engine(url, side):
    engine = create_engine(url, poolclass=NullPool, hide_parameters=True,
                           connect_args={"connect_timeout": 15, "application_name": "decisioniq-mirror"})

    @event.listens_for(engine, "handle_error")
    def diagnose(context):
        if context.connection is None:
            log.error("DecisionIQ standby %s connection failed (%s)",
                      side, _connection_failure(context.original_exception))

    return engine


def _engines(source, dest):
    src, dst = _url(source), _url(dest)
    if (src.host, src.database) == (dst.host, dst.database):
        raise ValueError("Standby must be a separate database")
    if not dst.host.endswith(".neon.tech") or "-pooler." in dst.host or dst.query.get("sslmode") != "verify-full":
        raise ValueError("Verified Neon TLS required")
    if dst.query.get("sslrootcert") == "system":
        bundle = ssl.get_default_verify_paths().cafile
        if bundle:
            dst = dst.update_query_dict({"sslrootcert": bundle})
    if "sslmode" not in src.query:
        src = src.update_query_dict({"sslmode": "require"})
    return _engine(src, "source"), _engine(dst, "target")


def _layout(conn):
    schema = inspect(conn)
    names = set(schema.get_table_names(schema="public"))
    if names - {STATE} != {t.name for t in TABLES}:
        raise RuntimeError("Unexpected database tables")
    columns = schema.get_multi_columns(schema="public")
    for table in TABLES:
        fields = {c["name"]: str(c["type"]) for c in columns["public", table.name]}
        expected = {c.name: c.type.compile(dialect=conn.dialect) for c in table.columns}
        if fields != expected:
            raise RuntimeError("Schema drift")


def _columns(table):
    # Identifiers come exclusively from the application's static ORM definitions.
    return ", ".join('"' + c.name + '"' for c in table.columns)


def _manifest(conn):
    # Stable column order, including bytea. Only per-table digests leave PostgreSQL.
    queries = []
    for table in TABLES:
        cols = _columns(table)
        queries.append(f"""
            SELECT '{table.name}', count(*),
              encode(sha256(convert_to(coalesce(string_agg(
                encode(sha256(record_send(ROW({cols}))), 'hex'), '' ORDER BY id COLLATE "C"
              ), ''), 'UTF8')), 'hex')
            FROM public."{table.name}"
        """)
    return {name: [count, digest] for name, count, digest in conn.exec_driver_sql(" UNION ALL ".join(queries))}


def _transfer(source, dest, tables):
    # Hold no DataFrames or complete dumps. COPY handles nulls, bytea and text.
    with source.connection.driver_connection.cursor() as src, dest.connection.driver_connection.cursor() as dst:
        for t in reversed(tables):
            dst.execute(f'DELETE FROM public."{t.name}"')
        for t in tables:
            columns = _columns(t)
            with src.copy(f'COPY (SELECT {columns} FROM public."{t.name}") TO STDOUT (FORMAT BINARY)') as reader:
                with dst.copy(f'COPY public."{t.name}" ({columns}) FROM STDIN (FORMAT BINARY)') as writer:
                    for record in reader:
                        writer.write(record)


def _fence(src):
    # Block late writes from the previous Render instance during rolling deployment.
    src.exec_driver_sql("""
        CREATE OR REPLACE FUNCTION public.decisioniq_retired() RETURNS trigger
        LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Database retired'; END $$
    """)
    for t in TABLES:
        src.exec_driver_sql(f"""
            CREATE OR REPLACE TRIGGER decisioniq_retired
            BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON public."{t.name}"
            FOR EACH STATEMENT EXECUTE FUNCTION public.decisioniq_retired()
        """)


def snapshot(source, dest, *, promote=False):
    """Return true only when promotion is durable. Serialize all workers on Neon."""
    origin = hashlib.sha256(f"{source.url.host}/{source.url.database}".encode()).hexdigest()
    with dest.connect() as dst:
        # Direct (unpooled) connection. Keep this session lock across commits.
        dst.exec_driver_sql("SET lock_timeout = '10s'")
        dst.exec_driver_sql("SET statement_timeout = '120s'")
        dst.exec_driver_sql("SET search_path = public")
        dst.exec_driver_sql(f"SELECT pg_advisory_lock({LOCK})")
        existing = set(inspect(dst).get_table_names(schema="public"))
        if not existing:
            Base.metadata.create_all(dst)
            dst.exec_driver_sql("""
                CREATE TABLE public.decisioniq_standby (
                  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
                  origin text NOT NULL, phase text NOT NULL, manifest jsonb NOT NULL,
                  verified_at timestamptz NOT NULL DEFAULT clock_timestamp()
                )
            """)
        elif STATE not in existing:
            raise RuntimeError("Refusing populated destination")
        state = dst.exec_driver_sql("SELECT origin, phase, manifest FROM public.decisioniq_standby").first()
        if state and state.origin != origin:
            raise RuntimeError("Standby belongs to a different origin")
        if state and state.phase == "primary":
            return True
        if state and state.phase != "mirror" and not (promote and state.phase == "ready"):
            raise RuntimeError("Standby is locked for promotion")
        _layout(dst)
        names = ", ".join(f'public."{t.name}"' for t in TABLES)
        dst.exec_driver_sql(f"LOCK TABLE {names} IN SHARE ROW EXCLUSIVE MODE")
        before = _manifest(dst)
        if (not state and any(v[0] for v in before.values())) or (state and state.manifest != before):
            raise RuntimeError("Standby changed independently")
        with source.begin() as src:
            src.exec_driver_sql("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ" + ("" if promote else " READ ONLY"))
            src.exec_driver_sql("SET LOCAL lock_timeout = '10s'")
            src.exec_driver_sql("SET LOCAL statement_timeout = '120s'")
            if promote:
                src.exec_driver_sql(f"LOCK TABLE {names} IN SHARE ROW EXCLUSIVE MODE")
                _fence(src)
            _layout(src)
            manifest = _manifest(src)
            changed = {t.name for t in TABLES if before[t.name] != manifest[t.name]}
            for t in TABLES:
                if any(fk.column.table.name in changed for fk in t.foreign_keys):
                    changed.add(t.name)
            if changed:
                _transfer(src, dst, [t for t in TABLES if t.name in changed])
                if _manifest(dst) != manifest:
                    raise RuntimeError("Standby verification failed")
            dst.execute(text("""
                INSERT INTO public.decisioniq_standby (origin, phase, manifest)
                VALUES (:origin, :phase, CAST(:manifest AS jsonb))
                ON CONFLICT (singleton) DO UPDATE SET phase=excluded.phase,
                  manifest=excluded.manifest, verified_at=clock_timestamp()
            """), dict(origin=origin, phase="ready" if promote else "mirror", manifest=json.dumps(manifest)))
            dst.commit()
        # Source fence is now committed. A crash in 'ready' can retry with promote.
        if promote:
            dst.exec_driver_sql("UPDATE public.decisioniq_standby SET phase='primary' WHERE phase='ready'")
            dst.commit()
        return promote


def run(*, promote=False):
    source, dest = _engines(os.environ["DATABASE_URL"], os.environ["DECISIONIQ_NEON_URL"])
    return snapshot(source, dest, promote=promote)


def configure():
    """Called once at app construction, before WorkspaceStore initializes."""
    mode = os.getenv("DECISIONIQ_NEON_MODE", "off")
    if mode == "off":
        return
    if mode == "promote":
        try:
            if not run(promote=True):
                raise RuntimeError()
        except Exception:
            raise RuntimeError("Neon promotion incomplete. Check database state before retrying.") from None
        os.environ["DATABASE_URL"] = os.environ["DECISIONIQ_NEON_URL"]
        os.environ["DECISIONIQ_NEON_MODE"] = "off"
        return
    if mode != "mirror":
        raise RuntimeError("Invalid standby mode")
    stop = Event()

    def worker():
        while not stop.is_set():
            try:
                if run():
                    log.warning("DecisionIQ standby already promoted. Stopping snapshot worker.")
                    return
                log.info("DecisionIQ standby snapshot verified")
                delay = 900
            except Exception as exc:
                code = getattr(getattr(exc, "orig", exc), "sqlstate", None)
                log.error("DecisionIQ standby snapshot failed (%s, SQLSTATE %s)", type(exc).__name__, code)
                delay = 120
            stop.wait(delay)

    @asynccontextmanager
    async def lifespan(app):
        Thread(target=worker, name="postgres-mirror", daemon=True).start()

        try:
            yield
        finally:
            stop.set()

    return lifespan

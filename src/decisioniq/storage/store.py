"""Persistent workspace, dataset, version, contract, experiment, and scenario storage (SQLite/PostgreSQL + database-backed Parquet)."""

from __future__ import annotations

import json
import os
from io import BytesIO
from contextvars import ContextVar
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import pandas as pd
from sqlalchemy import Boolean, Column, ForeignKey, Index, Integer, LargeBinary, String, Text, create_engine, delete, inspect, select, text, and_, or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import DeclarativeBase, deferred, sessionmaker

from decisioniq.utils.config import PROJECT_ROOT


class Base(DeclarativeBase):
    pass


PUBLIC_DEMO_IDS = frozenset(f"ds_demo_{key}" for key in ("manufacturing", "banking", "retail_supermarket_v1", "synthetic"))
PUBLIC_PROJECT_IDS = frozenset(id.replace("ds_demo_", "proj_demo_") for id in PUBLIC_DEMO_IDS)
read_only_demo = ContextVar("read_only_demo", default=False)


class UserRecord(Base):
    __tablename__ = "users"
    id = Column(String(64), primary_key=True)
    email = Column(String(254), nullable=False, unique=True)
    password_hash = Column(Text, nullable=False)
    created_at = Column(String(64), nullable=False)


class AuthSessionRecord(Base):
    __tablename__ = "auth_sessions"
    id = Column(String(64), primary_key=True)
    user_id = Column(String(64), ForeignKey("users.id"), nullable=False, index=True)
    expires_at = Column(Integer, nullable=False)


class ProjectRecord(Base):
    __tablename__ = "projects"

    id = Column(String(64), primary_key=True)
    user_id = Column(String(64), ForeignKey("users.id"), nullable=True, index=True)
    name = Column(String(200), nullable=False)
    industry = Column(String(64), nullable=False, default="generic")
    description = Column(Text, default="")
    is_demo = Column(Boolean, default=False, nullable=False)
    created_at = Column(String(64), nullable=False)


class DatasetRecord(Base):
    __tablename__ = "datasets"
    __table_args__ = (Index("uq_datasets_user_hash", "user_id", "file_hash", unique=True),)

    id = Column(String(64), primary_key=True)
    user_id = Column(String(64), ForeignKey("users.id"), nullable=True, index=True)
    raw_data = deferred(Column(LargeBinary, nullable=True))
    project_id = Column(String(64), nullable=False, index=True)
    name = Column(String(255), nullable=False)
    industry = Column(String(64), nullable=False, default="generic")
    is_demo = Column(Boolean, default=False, nullable=False)
    active_version_id = Column(String(64), nullable=True)
    raw_path = Column(Text, nullable=True)
    file_hash = Column(String(128), nullable=True)
    created_at = Column(String(64), nullable=False)


class DatasetVersionRecord(Base):
    __tablename__ = "dataset_versions"

    id = Column(String(64), primary_key=True)
    dataset_id = Column(String(64), nullable=False, index=True)
    version_number = Column(Integer, nullable=False)
    parent_version_id = Column(String(64), nullable=True)
    parquet_path = Column(Text, nullable=False)
    parquet_data = deferred(Column(LargeBinary, nullable=True))
    row_count = Column(Integer, nullable=False)
    column_count = Column(Integer, nullable=False)
    schema_fingerprint = Column(String(128), nullable=False)
    recipe_json = Column(Text, default="[]")
    notes = Column(Text, default="")
    created_at = Column(String(64), nullable=False)


class ArtifactRecord(Base):
    """Generic JSON artifact store for contracts, semantic overrides, analysis runs, ML experiments, scenarios, and saved views."""

    __tablename__ = "workspace_artifacts"

    id = Column(String(64), primary_key=True)
    dataset_id = Column(String(64), nullable=False, index=True)
    version_id = Column(String(64), nullable=True)
    kind = Column(String(64), nullable=False, index=True)
    name = Column(String(255), nullable=False, default="")
    payload_json = Column(Text, nullable=False)
    created_at = Column(String(64), nullable=False)


class WorkspaceStore:
    """SQLAlchemy persistence for accounts, raw bytes, and immutable Parquet versions."""

    def __init__(self, db_path: str | Path | None = None, processed_dir: str | Path | None = None):
        self.db_path = Path(db_path or os.getenv("DECISIONIQ_DB_PATH") or (PROJECT_ROOT / "data" / "warehouse" / "decisioniq.db"))
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self.processed_dir = Path(processed_dir) if processed_dir else (PROJECT_ROOT / "data" / "processed")
        self.processed_dir.mkdir(parents=True, exist_ok=True)

        url = os.getenv("DATABASE_URL") if db_path is None else None
        url = url or f"sqlite:///{self.db_path}"
        if url.startswith(("postgres://", "postgresql://")):
            url = "postgresql+psycopg://" + url.split("://", 1)[1]
        args = {"check_same_thread": False} if url.startswith("sqlite") else {}
        if url.startswith("postgresql") and os.getenv("DECISIONIQ_ENV", "").lower() == "production":
            from sqlalchemy.engine import make_url
            mode = make_url(url).query.get("sslmode", "require")
            if mode not in {"require", "verify-ca", "verify-full"}:
                raise RuntimeError("Production PostgreSQL requires TLS.")
            args["sslmode"] = mode
        self.engine = create_engine(url, connect_args=args, pool_pre_ping=True, hide_parameters=True)
        Base.metadata.create_all(self.engine)
        # Additive migration for existing SQLite and PostgreSQL installations.
        with self.engine.begin() as conn:
            if conn.dialect.name == "postgresql":
                conn.execute(text("SELECT pg_advisory_xact_lock(18394721)"))
            binary = LargeBinary().compile(dialect=conn.dialect)
            for table, columns in {
                "projects": {"user_id": "VARCHAR(64) REFERENCES users(id)"},
                "datasets": {"user_id": "VARCHAR(64) REFERENCES users(id)", "raw_data": binary},
                "dataset_versions": {"parquet_data": binary},
            }.items():
                existing = {c["name"] for c in inspect(conn).get_columns(table)}
                for name, datatype in columns.items():
                    if name not in existing:
                        conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {name} {datatype}"))
            conn.execute(text("CREATE UNIQUE INDEX IF NOT EXISTS uq_datasets_user_hash ON datasets(user_id, file_hash)"))
            conn.execute(text("CREATE INDEX IF NOT EXISTS ix_projects_user_id ON projects(user_id)"))
            conn.execute(text("CREATE INDEX IF NOT EXISTS ix_datasets_user_id ON datasets(user_id)"))
        self.SessionLocal = sessionmaker(bind=self.engine, autoflush=False, autocommit=False)

    @staticmethod
    def _now() -> str:
        return datetime.now(timezone.utc).isoformat()

    def ensure_default_project(self, project_id: str = "proj_default", name: str = "Default Workspace", industry: str = "generic", is_demo: bool = False, user_id: str | None = None) -> dict[str, Any]:
        with self.SessionLocal() as s:
            existing = s.get(ProjectRecord, project_id)
            if existing:
                return self._project_dict(existing)
            rec = ProjectRecord(id=project_id, name=name, industry=industry, is_demo=is_demo, user_id=user_id, created_at=self._now())
            s.add(rec)
            try:
                s.commit()
            except IntegrityError:
                s.rollback()
                rec = s.get(ProjectRecord, project_id)
                if not rec or rec.user_id != user_id:
                    raise
            return self._project_dict(rec)

    @staticmethod
    def _project_dict(r: ProjectRecord) -> dict[str, Any]:
        return {"id": r.id, "name": r.name, "industry": r.industry, "description": r.description, "is_demo": r.is_demo, "created_at": r.created_at}

    def list_projects(self, user_id: str | None = None) -> list[dict[str, Any]]:
        with self.SessionLocal() as s:
            rows = s.scalars(select(ProjectRecord).where(or_(and_(ProjectRecord.is_demo.is_(True), ProjectRecord.user_id.is_(None), ProjectRecord.id.in_(PUBLIC_PROJECT_IDS)), and_(ProjectRecord.user_id == user_id, ProjectRecord.user_id.is_not(None)))).order_by(ProjectRecord.created_at.desc())).all()
            return [self._project_dict(r) for r in rows]

    def create_project(self, name: str, industry: str = "generic", description: str = "", is_demo: bool = False, user_id: str | None = None) -> dict[str, Any]:
        pid = f"proj_{uuid.uuid4().hex}"
        with self.SessionLocal() as s:
            rec = ProjectRecord(id=pid, name=name, industry=industry, description=description, is_demo=is_demo, user_id=user_id, created_at=self._now())
            s.add(rec)
            s.commit()
            return self._project_dict(rec)

    def owned_project(self, user_id: str, project_id: str) -> str | None:
        if project_id == "proj_default":
            project_id = f"proj_user_{user_id}"
            self.ensure_default_project(project_id, "My workspace", user_id=user_id)
        with self.SessionLocal() as s:
            project = s.get(ProjectRecord, project_id)
            return project_id if project and project.user_id == user_id and not project.is_demo else None

    def find_duplicate(self, user_id: str, file_hash: str) -> str | None:
        with self.SessionLocal() as s:
            return s.scalar(select(DatasetRecord.id).where(DatasetRecord.user_id == user_id, DatasetRecord.file_hash == file_hash))

    def dataset_access(self, dataset_id: str) -> tuple[str | None, bool] | None:
        with self.SessionLocal() as s:
            row = s.get(DatasetRecord, dataset_id)
            return (row.user_id, bool(row.is_demo and row.user_id is None and row.id in PUBLIC_DEMO_IDS)) if row else None

    def has_database_snapshot(self, dataset_id: str) -> bool:
        with self.SessionLocal() as s:
            ds = s.get(DatasetRecord, dataset_id)
            return bool(ds and ds.active_version_id and s.scalar(
                select(DatasetVersionRecord.parquet_data.is_not(None)).where(
                    DatasetVersionRecord.id == ds.active_version_id,
                    DatasetVersionRecord.dataset_id == dataset_id,
                )
            ))

    def register_dataset(
        self,
        *,
        project_id: str,
        name: str,
        industry: str,
        df: pd.DataFrame,
        schema_fingerprint: str,
        raw_path: str | None = None,
        file_hash: str | None = None,
        is_demo: bool = False,
        dataset_id: str | None = None,
        user_id: str | None = None,
        raw_data: bytes | None = None,
    ) -> dict[str, Any]:
        ds_id = dataset_id or f"ds_{uuid.uuid4().hex}"
        ver_id = f"ver_{uuid.uuid4().hex}"

        # Normalize mixed object columns safely to string before Parquet export if needed
        df_to_write = df.copy()
        for col in df_to_write.columns:
            if pd.api.types.is_object_dtype(df_to_write[col]):
                non_null = df_to_write[col].dropna()
                if not non_null.empty:
                    types = {type(v).__name__ for v in non_null.head(200)}
                    if len(types) > 1 or "str" in types:
                        df_to_write[col] = df_to_write[col].where(df_to_write[col].isna(), df_to_write[col].astype(str))

        buffer = BytesIO()
        df_to_write.to_parquet(buffer, index=False)

        with self.SessionLocal() as s:
            existing = s.get(DatasetRecord, ds_id)
            if existing is None:
                ds = DatasetRecord(
                    id=ds_id,
                    project_id=project_id,
                    user_id=user_id,
                    raw_data=raw_data,
                    name=name,
                    industry=industry,
                    is_demo=is_demo,
                    active_version_id=ver_id,
                    raw_path=raw_path,
                    file_hash=file_hash,
                    created_at=self._now(),
                )
                s.add(ds)
                ver_num = 1
                parent_id = None
            else:
                ver_num = len(s.scalars(select(DatasetVersionRecord).where(DatasetVersionRecord.dataset_id == ds_id)).all()) + 1
                parent_id = existing.active_version_id
                existing.active_version_id = ver_id

            ver = DatasetVersionRecord(
                id=ver_id,
                dataset_id=ds_id,
                version_number=ver_num,
                parent_version_id=parent_id,
                parquet_path="",
                parquet_data=buffer.getvalue(),
                row_count=len(df),
                column_count=len(df.columns),
                schema_fingerprint=schema_fingerprint,
                recipe_json="[]",
                notes="Initial ingestion" if ver_num == 1 else "Updated snapshot",
                created_at=self._now(),
            )
            s.add(ver)
            s.commit()

        return self.get_dataset(ds_id)  # type: ignore[return-value]

    def add_version(
        self,
        dataset_id: str,
        df: pd.DataFrame,
        schema_fingerprint: str,
        recipe: list[dict[str, Any]],
        notes: str = "",
    ) -> dict[str, Any]:
        with self.SessionLocal() as s:
            ds = s.get(DatasetRecord, dataset_id)
            if ds is None:
                raise KeyError(f"Dataset not found: {dataset_id}")
            versions = s.scalars(select(DatasetVersionRecord).where(DatasetVersionRecord.dataset_id == dataset_id)).all()
            ver_num = len(versions) + 1
            ver_id = f"ver_{uuid.uuid4().hex}"

            df_to_write = df.copy()
            for col in df_to_write.columns:
                if pd.api.types.is_object_dtype(df_to_write[col]):
                    df_to_write[col] = df_to_write[col].where(df_to_write[col].isna(), df_to_write[col].astype(str))
            buffer = BytesIO()
            df_to_write.to_parquet(buffer, index=False)

            ver = DatasetVersionRecord(
                id=ver_id,
                dataset_id=dataset_id,
                version_number=ver_num,
                parent_version_id=ds.active_version_id,
                parquet_path="",
                parquet_data=buffer.getvalue(),
                row_count=len(df),
                column_count=len(df.columns),
                schema_fingerprint=schema_fingerprint,
                recipe_json=json.dumps(recipe),
                notes=notes,
                created_at=self._now(),
            )
            s.add(ver)
            ds.active_version_id = ver_id
            s.commit()
            return self._version_dict(ver)

    def rollback_version(self, dataset_id: str, version_id: str) -> dict[str, Any]:
        with self.SessionLocal() as s:
            ds = s.get(DatasetRecord, dataset_id)
            ver = s.get(DatasetVersionRecord, version_id)
            if ds is None or ver is None or ver.dataset_id != dataset_id:
                raise KeyError("Dataset or version not found.")
            ds.active_version_id = version_id
            s.commit()
            return self._version_dict(ver)

    @staticmethod
    def _version_dict(v: DatasetVersionRecord) -> dict[str, Any]:
        return {
            "id": v.id,
            "dataset_id": v.dataset_id,
            "version_number": v.version_number,
            "parent_version_id": v.parent_version_id,
            "row_count": v.row_count,
            "column_count": v.column_count,
            "schema_fingerprint": v.schema_fingerprint,
            "recipe": json.loads(v.recipe_json or "[]"),
            "notes": v.notes,
            "created_at": v.created_at,
        }

    def list_datasets(self, project_id: str | None = None, user_id: str | None = None) -> list[dict[str, Any]]:
        with self.SessionLocal() as s:
            stmt = select(DatasetRecord).where(or_(and_(DatasetRecord.is_demo.is_(True), DatasetRecord.user_id.is_(None), DatasetRecord.id.in_(PUBLIC_DEMO_IDS)), and_(DatasetRecord.user_id == user_id, DatasetRecord.user_id.is_not(None)))).order_by(DatasetRecord.created_at.desc())
            if project_id:
                stmt = stmt.where(DatasetRecord.project_id == project_id)
            rows = s.scalars(stmt).all()
            out = []
            for r in rows:
                ver = s.get(DatasetVersionRecord, r.active_version_id) if r.active_version_id else None
                out.append({
                    "id": r.id,
                    "project_id": r.project_id,
                    "name": r.name,
                    "industry": r.industry,
                    "is_demo": r.is_demo,
                    "active_version_id": r.active_version_id,
                    "row_count": ver.row_count if ver else 0,
                    "column_count": ver.column_count if ver else 0,
                    "file_hash": r.file_hash,
                    "created_at": r.created_at,
                })
            return out

    def get_dataset(self, dataset_id: str) -> dict[str, Any] | None:
        with self.SessionLocal() as s:
            r = s.get(DatasetRecord, dataset_id)
            if not r:
                return None
            versions = s.scalars(
                select(DatasetVersionRecord).where(DatasetVersionRecord.dataset_id == dataset_id).order_by(DatasetVersionRecord.version_number.asc())
            ).all()
            active_ver = s.get(DatasetVersionRecord, r.active_version_id) if r.active_version_id else None
            return {
                "id": r.id,
                "project_id": r.project_id,
                "name": r.name,
                "industry": r.industry,
                "is_demo": r.is_demo,
                "active_version_id": r.active_version_id,
                "row_count": active_ver.row_count if active_ver else 0,
                "column_count": active_ver.column_count if active_ver else 0,
                "file_hash": r.file_hash,
                "created_at": r.created_at,
                "versions": [self._version_dict(v) for v in versions],
            }

    def delete_dataset(self, dataset_id: str) -> bool:
        """Delete a dataset, its versions, and stored artifacts (best-effort file cleanup)."""
        paths_to_remove: list[str] = []
        with self.SessionLocal() as s:
            ds = s.get(DatasetRecord, dataset_id)
            if not ds:
                return False
            versions = s.scalars(
                select(DatasetVersionRecord).where(DatasetVersionRecord.dataset_id == dataset_id)
            ).all()
            paths_to_remove = [v.parquet_path for v in versions if v.parquet_path]
            s.execute(delete(ArtifactRecord).where(ArtifactRecord.dataset_id == dataset_id))
            s.execute(delete(DatasetVersionRecord).where(DatasetVersionRecord.dataset_id == dataset_id))
            s.delete(ds)
            s.commit()
        for p in paths_to_remove:
            try:
                fp = Path(p)
                if fp.is_file():
                    fp.unlink()
            except OSError:
                pass
        return True

    def load_dataframe(self, dataset_id: str, version_id: str | None = None) -> pd.DataFrame:
        with self.SessionLocal() as s:
            ds = s.get(DatasetRecord, dataset_id)
            if ds is None:
                raise KeyError(f"Dataset not found: {dataset_id}")
            vid = version_id or ds.active_version_id
            ver = s.get(DatasetVersionRecord, vid) if vid else None
            if ver is None or ver.dataset_id != dataset_id:
                raise FileNotFoundError("Dataset version not found.")
            if ver.parquet_data is not None:
                return pd.read_parquet(BytesIO(ver.parquet_data))
            if not Path(ver.parquet_path).is_file():
                raise FileNotFoundError(f"Parquet snapshot missing for dataset {dataset_id} version {vid}")
            return pd.read_parquet(ver.parquet_path)

    def update_dataset_industry(self, dataset_id: str, industry: str) -> None:
        with self.SessionLocal() as s:
            ds = s.get(DatasetRecord, dataset_id)
            if ds:
                ds.industry = industry
                s.commit()

    def save_artifact(
        self,
        *,
        dataset_id: str,
        kind: str,
        payload: dict[str, Any],
        version_id: str | None = None,
        name: str = "",
        artifact_id: str | None = None,
    ) -> str:
        aid = artifact_id or f"art_{uuid.uuid4().hex}"
        if read_only_demo.get():
            return aid
        serialized = json.dumps(payload, ensure_ascii=False, allow_nan=False, default=str)
        with self.SessionLocal() as s:
            if not s.get(DatasetRecord, dataset_id):
                raise KeyError("Dataset no longer exists.")
            if version_id:
                version = s.get(DatasetVersionRecord, version_id)
                if not version or version.dataset_id != dataset_id:
                    raise KeyError("Dataset version not found.")
            existing = s.get(ArtifactRecord, aid)
            if existing and existing.dataset_id != dataset_id:
                raise KeyError("Artifact not found.")
            if existing:
                existing.payload_json = serialized
                existing.version_id = version_id
                existing.name = name or existing.name
            else:
                rec = ArtifactRecord(
                    id=aid,
                    dataset_id=dataset_id,
                    version_id=version_id,
                    kind=kind,
                    name=name,
                    payload_json=serialized,
                    created_at=self._now(),
                )
                s.add(rec)
            s.commit()
        return aid

    def get_latest_artifact(self, dataset_id: str, kind: str, version_id: str | None = None) -> dict[str, Any] | None:
        with self.SessionLocal() as s:
            stmt = select(ArtifactRecord).where(ArtifactRecord.dataset_id == dataset_id, ArtifactRecord.kind == kind)
            if version_id:
                stmt = stmt.where(ArtifactRecord.version_id == version_id)
            stmt = stmt.order_by(ArtifactRecord.created_at.desc())
            rec = s.scalars(stmt).first()
            if not rec:
                return None
            return {
                "id": rec.id,
                "dataset_id": rec.dataset_id,
                "version_id": rec.version_id,
                "kind": rec.kind,
                "name": rec.name,
                "created_at": rec.created_at,
                "payload": json.loads(rec.payload_json),
            }

    def list_artifacts(self, dataset_id: str, kind: str | None = None) -> list[dict[str, Any]]:
        with self.SessionLocal() as s:
            stmt = select(ArtifactRecord).where(ArtifactRecord.dataset_id == dataset_id)
            if kind:
                stmt = stmt.where(ArtifactRecord.kind == kind)
            stmt = stmt.order_by(ArtifactRecord.created_at.desc())
            rows = s.scalars(stmt).all()
            return [
                {
                    "id": r.id,
                    "dataset_id": r.dataset_id,
                    "version_id": r.version_id,
                    "kind": r.kind,
                    "name": r.name,
                    "created_at": r.created_at,
                    "payload": json.loads(r.payload_json),
                }
                for r in rows
            ]

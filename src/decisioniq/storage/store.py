"""Persistent workspace, dataset, version, contract, experiment, and scenario storage (SQLite + Parquet)."""

from __future__ import annotations

import json
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import pandas as pd
from sqlalchemy import Boolean, Column, DateTime, Integer, String, Text, create_engine, delete, select
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from decisioniq.utils.config import PROJECT_ROOT


class Base(DeclarativeBase):
    pass


class ProjectRecord(Base):
    __tablename__ = "projects"

    id = Column(String(64), primary_key=True)
    name = Column(String(200), nullable=False)
    industry = Column(String(64), nullable=False, default="generic")
    description = Column(Text, default="")
    is_demo = Column(Boolean, default=False, nullable=False)
    created_at = Column(String(64), nullable=False)


class DatasetRecord(Base):
    __tablename__ = "datasets"

    id = Column(String(64), primary_key=True)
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
    """SQLite + Parquet persistent store preserving raw uploads untouched."""

    def __init__(self, db_path: str | Path | None = None, processed_dir: str | Path | None = None):
        self.db_path = Path(db_path) if db_path else (PROJECT_ROOT / "data" / "warehouse" / "decisioniq.db")
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self.processed_dir = Path(processed_dir) if processed_dir else (PROJECT_ROOT / "data" / "processed")
        self.processed_dir.mkdir(parents=True, exist_ok=True)

        self.engine = create_engine(f"sqlite:///{self.db_path}", connect_args={"check_same_thread": False})
        Base.metadata.create_all(self.engine)
        self.SessionLocal = sessionmaker(bind=self.engine, autoflush=False, autocommit=False)

    @staticmethod
    def _now() -> str:
        return datetime.now(timezone.utc).isoformat()

    def ensure_default_project(self, project_id: str = "proj_default", name: str = "Default Workspace", industry: str = "generic", is_demo: bool = False) -> dict[str, Any]:
        with self.SessionLocal() as s:
            existing = s.get(ProjectRecord, project_id)
            if existing:
                return self._project_dict(existing)
            rec = ProjectRecord(id=project_id, name=name, industry=industry, is_demo=is_demo, created_at=self._now())
            s.add(rec)
            s.commit()
            return self._project_dict(rec)

    @staticmethod
    def _project_dict(r: ProjectRecord) -> dict[str, Any]:
        return {"id": r.id, "name": r.name, "industry": r.industry, "description": r.description, "is_demo": r.is_demo, "created_at": r.created_at}

    def list_projects(self) -> list[dict[str, Any]]:
        with self.SessionLocal() as s:
            rows = s.scalars(select(ProjectRecord).order_by(ProjectRecord.created_at.desc())).all()
            return [self._project_dict(r) for r in rows]

    def create_project(self, name: str, industry: str = "generic", description: str = "", is_demo: bool = False) -> dict[str, Any]:
        pid = f"proj_{uuid.uuid4().hex[:10]}"
        with self.SessionLocal() as s:
            rec = ProjectRecord(id=pid, name=name, industry=industry, description=description, is_demo=is_demo, created_at=self._now())
            s.add(rec)
            s.commit()
            return self._project_dict(rec)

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
    ) -> dict[str, Any]:
        ds_id = dataset_id or f"ds_{uuid.uuid4().hex[:10]}"
        ver_id = f"ver_{uuid.uuid4().hex[:10]}"
        pq_path = self.processed_dir / f"{ds_id}_{ver_id}.parquet"

        # Normalize mixed object columns safely to string before Parquet export if needed
        df_to_write = df.copy()
        for col in df_to_write.columns:
            if pd.api.types.is_object_dtype(df_to_write[col]):
                non_null = df_to_write[col].dropna()
                if not non_null.empty:
                    types = {type(v).__name__ for v in non_null.head(200)}
                    if len(types) > 1 or "str" in types:
                        df_to_write[col] = df_to_write[col].where(df_to_write[col].isna(), df_to_write[col].astype(str))

        df_to_write.to_parquet(pq_path, index=False)

        with self.SessionLocal() as s:
            existing = s.get(DatasetRecord, ds_id)
            if existing is None:
                ds = DatasetRecord(
                    id=ds_id,
                    project_id=project_id,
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
                parquet_path=str(pq_path),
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
            ver_id = f"ver_{uuid.uuid4().hex[:10]}"
            pq_path = self.processed_dir / f"{dataset_id}_{ver_id}.parquet"

            df_to_write = df.copy()
            for col in df_to_write.columns:
                if pd.api.types.is_object_dtype(df_to_write[col]):
                    df_to_write[col] = df_to_write[col].where(df_to_write[col].isna(), df_to_write[col].astype(str))
            df_to_write.to_parquet(pq_path, index=False)

            ver = DatasetVersionRecord(
                id=ver_id,
                dataset_id=dataset_id,
                version_number=ver_num,
                parent_version_id=ds.active_version_id,
                parquet_path=str(pq_path),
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

    def list_datasets(self, project_id: str | None = None) -> list[dict[str, Any]]:
        with self.SessionLocal() as s:
            stmt = select(DatasetRecord).order_by(DatasetRecord.created_at.desc())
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
            if ver is None or not Path(ver.parquet_path).is_file():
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
        aid = artifact_id or f"art_{uuid.uuid4().hex[:10]}"
        serialized = json.dumps(payload, ensure_ascii=False, allow_nan=False, default=str)
        with self.SessionLocal() as s:
            existing = s.get(ArtifactRecord, aid)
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

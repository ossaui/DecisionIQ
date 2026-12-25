"""FastAPI application exposing DecisionIQ Universal Data Intelligence & Decision Engineering APIs."""

from __future__ import annotations

import json
import hashlib
import tempfile
import os
import re
import threading
import time
import uuid
from pathlib import Path
from typing import Any, Literal
from urllib.parse import urlsplit
from decisioniq.api.guards import LOG, RequestGuard, MAX_ROWS, MAX_UPLOAD, MIB, inspect_file, validate_shape
from decisioniq.storage.jobs import QueueFull

import numpy as np
import pandas as pd
import yaml
from fastapi import Depends, Request, FastAPI, File, Form, HTTPException, Query, Response, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy.exc import IntegrityError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field

try:
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    pass

from decisioniq.ai import AIAnalystEngine
from decisioniq.business import BusinessIntelligenceEngine, DiagnosticEngine
from decisioniq.consistency import DataConsistencyEngine
from decisioniq.decision import DecisionStudioEngine
from decisioniq.ingestion import (
    UniversalDataLoader,
    compute_schema_fingerprint,
)
from decisioniq.ml import ExplainabilityEngine, ForecastingEngine, MLStudioEngine
from decisioniq.profiling import UniversalProfiler
from decisioniq.profiling.advanced_stats import AdvancedStatisticsEngine
from decisioniq.profiling.anomaly_intelligence import AnomalyIntelligenceEngine
from decisioniq.profiling.feature_intelligence import FeatureIntelligenceEngine
from decisioniq.profiling.temporal_intelligence import TemporalIntelligenceEngine
from decisioniq.reporting import ExportFormat, ReportAudience, ReportGenerator
from decisioniq.semantic import SemanticClassifier
from decisioniq.storage import JobManager, WorkspaceStore
from decisioniq.storage.store import read_only_demo
from decisioniq.api.auth import AuthService, Credentials, current_user, require_user
from decisioniq.transformation import TransformationPipeline, TransformationStep
from decisioniq.utils.config import PROJECT_ROOT, load_config, load_industry_config
from decisioniq.utils.retail import is_supermarket_schema
from decisioniq.validation import (
    BusinessRuleSet,
    ConstraintValidator,
    ContextualValidationEngine,
    DataQualityEngine,
    DatasetContract,
    RuleException,
    RuleExceptionManager,
    SchemaValidator,
    compare_versions,
    load_business_rules,
    load_industry_contract,
)


def _json_safe(obj: Any) -> Any:
    """Recursively sanitize numpy/pandas scalars and NaN/Inf for strict JSON compliance."""
    if obj is None:
        return None
    if isinstance(obj, dict):
        return {str(k): _json_safe(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [_json_safe(v) for v in obj]
    if isinstance(obj, (np.integer,)):
        return int(obj)
    if isinstance(obj, (np.floating, float)):
        val = float(obj)
        return val if np.isfinite(val) else None
    if isinstance(obj, (np.bool_, bool)):
        return bool(obj)
    if isinstance(obj, pd.Timestamp):
        return obj.isoformat()
    if pd.isna(obj) if not isinstance(obj, (str, bytes)) else False:
        return None
    return obj


# --- Request Schemas ---
class ProjectCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=120)
    industry: str = "generic"
    description: str = Field("", max_length=2000)


class SemanticOverrideRequest(BaseModel):
    overrides: dict[str, str]


class ContractUpdateRequest(BaseModel):
    contract: dict[str, Any]


class RuleSetUpdateRequest(BaseModel):
    rule_set: dict[str, Any]


class RuleExceptionRequest(BaseModel):
    rule_id: str
    industry: str = "generic"
    scope: str = "predicate"
    predicate_column: str | None = None
    predicate_pattern: str | None = None
    row_positions: list[int] = Field(default_factory=list)
    disposition: str = "accepted_exception"
    justification: str = Field(min_length=3)
    approved_by: str = "analyst"


class TransformRequest(BaseModel):
    operation: str
    columns: list[str] = Field(default_factory=list)
    params: dict[str, Any] = Field(default_factory=dict)
    reason: str = ""


class DiagnosticRequest(BaseModel):
    metric_column: str
    dimension_column: str | None = None
    date_column: str | None = None


class MLTrainRequest(BaseModel):
    target_column: str
    excluded_columns: list[str] = Field(default_factory=list)
    date_column: str | None = None
    business_objective: str = "balanced"
    sensitive_column: str | None = None


class UnsupervisedRequest(BaseModel):
    n_clusters: int = Field(4, ge=2, le=32)
    excluded_columns: list[str] = Field(default_factory=list)


class ForecastRequest(BaseModel):
    date_column: str
    value_column: str | None = None
    freq: Literal["D", "W", "ME", "M", "MS", "W-MON", "W-SUN"] = "D"
    horizon: int = Field(14, ge=1, le=60)


class ScenarioRequest(BaseModel):
    scenario_type: str | None = None
    demand_change_pct: float = Field(0.0, ge=-100, le=1000, allow_inf_nan=False)
    price_change_pct: float = Field(0.0, ge=-100, le=1000, allow_inf_nan=False)
    cost_change_pct: float = Field(0.0, ge=-100, le=1000, allow_inf_nan=False)
    return_reduction_pct: float = Field(0.0, ge=0, le=100, allow_inf_nan=False)
    budget_limit: float = Field(100_000.0, ge=0, le=1000000000000000.0, allow_inf_nan=False)
    unit_cost_ratio: float = Field(0.65, ge=0, le=10, allow_inf_nan=False)
    risk_tolerance: float = Field(0.1, ge=0, le=1, allow_inf_nan=False)


class OptimizeRequest(BaseModel):
    group_col: str | None = None
    value_col: str | None = None
    total_budget: float = Field(100_000.0, ge=0, le=1000000000000000.0, allow_inf_nan=False)
    max_share_per_segment: float = Field(0.45, ge=0, le=1, allow_inf_nan=False)
    min_share_per_segment: float = Field(0.05, ge=0, le=1, allow_inf_nan=False)


class AIQueryRequest(BaseModel):
    question: str = Field(min_length=1, max_length=4096, pattern=r"\S")


class SavedViewRequest(BaseModel):
    name: str = Field(min_length=1)
    page: str
    state: dict[str, Any]


class ReportRequest(BaseModel):
    audience: ReportAudience = "executive"
    format: ExportFormat = "json"


# --- Application Factory ---
def create_app(
    db_path: str | Path | None = None,
    processed_dir: str | Path | None = None,
    jwt_secret: str | None = None,
) -> FastAPI:
    production = os.getenv("DECISIONIQ_ENV", "").lower() == "production"
    app = FastAPI(
        openapi_url=None if production else "/openapi.json",
        title="DecisionIQ Universal Data Intelligence API",
        version="2.0.0",
        description="Universal Data Intelligence & Decision Engineering Platform — From Untrusted Data to Trusted Decisions.",
    )

    cors_origins = os.getenv("DECISIONIQ_CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000,http://localhost:5175,http://127.0.0.1:5175,http://localhost:5173,http://127.0.0.1:5173,http://localhost:8000,http://127.0.0.1:8000").split(",")
    origins = []
    for value in cors_origins:
        origin = value.strip().rstrip("/")
        parsed = urlsplit(origin)
        if (parsed.scheme in ({"https"} if production else {"http", "https"}) and parsed.hostname
                and not parsed.username and not parsed.password and not parsed.path
                and not parsed.query and not parsed.fragment and "*" not in origin):
            origins.append(origin)
    store = WorkspaceStore(db_path=db_path, processed_dir=processed_dir)
    auth = AuthService(store, jwt_secret)
    jobs = JobManager(max_workers=1)
    app.add_middleware(RequestGuard, auth=auth)
    app.add_middleware(
        CORSMiddleware, allow_origins=origins, allow_credentials=False,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "Accept"],
    )
    demo_lock = threading.Lock()
    demo_analysis_jobs: dict[str, str] = {}

    # In-memory cache of latest trained ML artifacts per dataset (not persisted as pickle for security)
    ml_artifacts_cache: dict[str, dict[str, Any]] = {}

    SAMPLE_DATASETS = {
        "manufacturing": {
            "name": "AI4I Predictive Maintenance (Demo)",
            "path": PROJECT_ROOT / "data" / "external" / "manufacturing" / "ai4i2020.csv",
            "industry": "manufacturing",
        },
        "banking": {
            "name": "Bank Marketing Campaign (Demo)",
            "path": PROJECT_ROOT / "data" / "external" / "banking" / "bank-full.csv",
            "industry": "banking",
        },
        "retail": {
            "name": "Supermarket Transactions (Retail Demo)",
            "path": PROJECT_ROOT / "data" / "demo" / "retail_supermarket.parquet",
            "industry": "retail",
            # Versioned workspace ID avoids reopening a cached Online Retail II demo.
            "storage_key": "retail_supermarket_v1",
        },
        "synthetic": {
            "name": "Synthetic Transactions Sample (Demo)",
            "path": PROJECT_ROOT / "data" / "synthetic" / "sample_transactions.csv",
            "industry": "generic",
        },
    }

    # A single dependency covers every dataset route, including reports, AI and analysis.
    # Only the fixed packaged sample IDs are public; legacy unowned uploads are quarantined.
    demo_post_routes = {"transform/preview", "diagnostics", "ml/train", "ml/unsupervised",
                        "forecast", "decision/simulate", "decision/optimize", "ai/query", "reports/export"}

    async def authorize(request: Request):
        route = request.scope.get("route")
        path = getattr(route, "path", "")
        principal = None if path in {"/api/v1/auth/login", "/api/v1/auth/register"} else auth.authenticate(request)
        request.state.principal = principal
        uid = principal["id"] if principal else None
        dataset_id = request.path_params.get("dataset_id")
        demo = False
        if dataset_id:
            access = store.dataset_access(dataset_id)
            if not access or (not access[1] and (not uid or access[0] != uid)):
                if not uid:
                    raise HTTPException(401, "Sign in to access personal datasets.")
                raise HTTPException(404, "Dataset not found.")
            demo = access[1]
            suffix = path.split("{dataset_id}", 1)[-1].lstrip("/")
            if demo and request.method != "GET" and not (request.method == "POST" and suffix in demo_post_routes):
                raise HTTPException(403, "Public sample workspaces are read-only. Upload a personal dataset to make changes.")
            dataset = store.get_dataset(dataset_id)
            if not dataset:
                raise HTTPException(404, "Dataset not found.")
            versions = {v["id"] for v in dataset["versions"]}
            for key in ("version_id", "baseline_version_id", "current_version_id"):
                value = request.path_params.get(key) or request.query_params.get(key)
                if value and value not in versions:
                    raise HTTPException(404, "Dataset version not found.")
        if path in {"/api/v1/datasets/upload", "/api/v1/projects"} and request.method == "POST" and not uid:
            raise HTTPException(401, "Sign in to manage your datasets.")
        user_token = current_user.set(uid)
        demo_token = read_only_demo.set(demo)
        try:
            yield
        finally:
            read_only_demo.reset(demo_token)
            current_user.reset(user_token)

    app.router.dependencies.append(Depends(authorize))

    @app.exception_handler(QueueFull)
    async def queue_full(request: Request, exc: QueueFull):
        return JSONResponse({"detail": "Analysis queue full. Retry shortly."}, 429, headers={"Retry-After": "10"})

    @app.exception_handler(RequestValidationError)
    async def safe_validation_errors(request: Request, exc: RequestValidationError):
        # Never reflect submitted credentials or other private input in validation errors.
        return JSONResponse(status_code=422, content={"detail": [
            {"loc": list(e["loc"]), "msg": e["msg"], "type": e["type"]} for e in exc.errors()
        ]})

    @app.post("/api/v1/auth/register", status_code=201)
    def register(req: Credentials, request: Request):
        return auth.register(req, request)

    @app.post("/api/v1/auth/login")
    def login(req: Credentials, request: Request):
        return auth.login(req, request)

    @app.get("/api/v1/auth/me")
    def me(request: Request):
        require_user()
        principal = request.state.principal
        return {"id": principal["id"], "email": principal["email"]}

    @app.post("/api/v1/auth/logout", status_code=204)
    def logout(request: Request):
        require_user()
        auth.logout(request.state.principal)
        return Response(status_code=204)

    def _get_dataset_and_df(dataset_id: str, version_id: str | None = None) -> tuple[dict[str, Any], pd.DataFrame]:
        ds = store.get_dataset(dataset_id)
        if not ds:
            raise HTTPException(status_code=404, detail=f"Dataset '{dataset_id}' not found.")
        try:
            df = store.load_dataframe(dataset_id, version_id=version_id)
        except FileNotFoundError as exc:
            raise HTTPException(status_code=404, detail="Dataset or version unavailable.") from exc
        return ds, df

    def _get_config(industry: str, df: pd.DataFrame | None = None) -> dict[str, Any]:
        if industry == "retail" and df is not None and is_supermarket_schema(df):
            return load_industry_config("supermarket")
        if industry in {"retail", "banking", "manufacturing"}:
            return load_industry_config(industry)
        return load_config()

    def _load_or_build_contract(dataset_id: str, df: pd.DataFrame, industry: str) -> DatasetContract:
        saved = store.get_latest_artifact(dataset_id, "contract")
        if saved:
            return DatasetContract.model_validate(saved["payload"])
        if industry == "retail" and is_supermarket_schema(df):
            return load_industry_contract("supermarket")
        if industry in {"retail", "banking", "manufacturing"}:
            try:
                return load_industry_contract(industry)
            except Exception:
                pass
        # Auto-generate baseline contract from DataFrame
        cols: dict[str, dict[str, Any]] = {}
        for c in df.columns:
            s = df[c]
            if pd.api.types.is_bool_dtype(s):
                dt = "boolean"
            elif pd.api.types.is_datetime64_any_dtype(s):
                dt = "datetime"
            elif pd.api.types.is_integer_dtype(s):
                dt = "integer"
            elif pd.api.types.is_float_dtype(s):
                dt = "numeric"
            else:
                dt = "string"
            cols[str(c)] = {"dtype": dt, "required": True, "nullable": bool(s.isna().any()), "severity": "medium"}
        return DatasetContract.model_validate({
            "name": f"Auto Contract ({dataset_id})",
            "version": "1.0.0",
            "industry": industry,
            "grain": "One record per row",
            "allow_extra_columns": True,
            "columns": cols,
        })

    def _load_or_build_ruleset(dataset_id: str, industry: str, df: pd.DataFrame) -> BusinessRuleSet | None:
        saved = store.get_latest_artifact(dataset_id, "rule_set")
        if saved:
            return BusinessRuleSet.model_validate(saved["payload"])
        if industry == "retail" and is_supermarket_schema(df):
            return load_business_rules("supermarket")
        if industry in {"retail", "banking", "manufacturing"}:
            try:
                return load_business_rules(industry)
            except Exception:
                return None
        return BusinessRuleSet(version="1.0.0", industry=industry, rules=[])

    def _load_exception_manager(dataset_id: str) -> RuleExceptionManager:
        items = store.list_artifacts(dataset_id, kind="rule_exception")
        excs = [RuleException.model_validate(it["payload"]) for it in items]
        return RuleExceptionManager(exceptions=excs)

    def _collect_context(dataset_id: str, version_id: str | None = None) -> dict[str, Any]:
        ds = store.get_dataset(dataset_id) or {}
        kinds = ["profiling", "quality", "validation", "consistency", "relationships", "anomalies", "temporal", "business", "ml", "explainability", "decision", "trust"]
        ctx: dict[str, Any] = {"dataset_name": ds.get("name", dataset_id), "industry": ds.get("industry", "generic")}
        for k in kinds:
            art = store.get_latest_artifact(dataset_id, k, version_id=version_id)
            ctx[k] = art["payload"] if art else None
        return ctx

    def _run_full_pipeline_sync(dataset_id: str, version_id: str | None = None, progress_cb=None, cancel_event=None) -> dict[str, Any]:
        ds, df = _get_dataset_and_df(dataset_id, version_id)
        vid = version_id or ds["active_version_id"]
        industry = ds["industry"]
        cfg = _get_config(industry, df)

        if progress_cb:
            progress_cb("inferring_schema", 0.15, "Inferring semantic column roles")
        sem_overrides = (store.get_latest_artifact(dataset_id, "semantic_overrides") or {}).get("payload", {})
        semantic = SemanticClassifier(overrides=sem_overrides).classify(df)
        store.save_artifact(dataset_id=dataset_id, version_id=vid, kind="semantic", payload=_json_safe(semantic))

        if cancel_event and cancel_event.is_set():
            return {"status": "cancelled"}

        if progress_cb:
            progress_cb("profiling", 0.35, "Running 7-engine statistical & structural profiler")
        profiling = UniversalProfiler(cfg).profile(df, metadata={"file_name": ds["name"], "file_hash": ds.get("file_hash")})
        store.save_artifact(dataset_id=dataset_id, version_id=vid, kind="profiling", payload=_json_safe(profiling))

        if cancel_event and cancel_event.is_set():
            return {"status": "cancelled"}

        if progress_cb:
            progress_cb("evaluating_contracts", 0.55, "Validating schema, constraints, and contextual business rules")
        contract = _load_or_build_contract(dataset_id, df, industry)
        schema_rep = SchemaValidator(contract).validate(df)
        constraint_rep = ConstraintValidator(contract).validate(df)
        rule_set = _load_or_build_ruleset(dataset_id, industry, df)
        exc_mgr = _load_exception_manager(dataset_id)
        val_rep = (
            ContextualValidationEngine(rule_set, exc_mgr).validate(df)
            if rule_set and rule_set.rules
            else {"industry": industry, "status": "not_applicable", "summary": {"affected_rows": 0, "total_rows": len(df)}, "issues": [], "disposition_summary": {}, "contextual_events": []}
        )
        store.save_artifact(dataset_id=dataset_id, version_id=vid, kind="schema_validation", payload=_json_safe(schema_rep))
        store.save_artifact(dataset_id=dataset_id, version_id=vid, kind="constraint_validation", payload=_json_safe(constraint_rep))
        store.save_artifact(dataset_id=dataset_id, version_id=vid, kind="validation", payload=_json_safe(val_rep))

        if progress_cb:
            progress_cb("checking_consistency", 0.72, "Checking consistency & scoring 7 data quality dimensions")
        consistency_rep = DataConsistencyEngine().analyze(df, industry=industry)
        store.save_artifact(dataset_id=dataset_id, version_id=vid, kind="consistency", payload=_json_safe(consistency_rep))

        temp_base = profiling["modules"].get("temporal", {}).get("result") or {}
        quality_rep = DataQualityEngine().evaluate(
            df,
            schema_report=schema_rep,
            constraint_report=constraint_rep,
            consistency_report=consistency_rep,
            temporal_report=temp_base,
            primary_key=contract.primary_key,
        )
        store.save_artifact(dataset_id=dataset_id, version_id=vid, kind="quality", payload=_json_safe(quality_rep))

        if progress_cb:
            progress_cb("computing_intelligence", 0.88, "Computing relationships, anomalies, temporal, and business KPIs")
        excluded = cfg.get("profiling", {}).get("relationships", {}).get("excluded_columns", [])
        rel_rep = FeatureIntelligenceEngine().analyze(df, excluded_columns=excluded)
        store.save_artifact(dataset_id=dataset_id, version_id=vid, kind="relationships", payload=_json_safe(rel_rep))

        anom_rep = AnomalyIntelligenceEngine().analyze(df, industry=industry, excluded_columns=cfg.get("profiling", {}).get("outliers", {}).get("excluded_columns", []))
        store.save_artifact(dataset_id=dataset_id, version_id=vid, kind="anomalies", payload=_json_safe(anom_rep))

        date_cols = cfg.get("profiling", {}).get("temporal", {}).get("date_columns", [])
        temp_rep = TemporalIntelligenceEngine().analyze(df, date_column=date_cols[0] if date_cols else None)
        store.save_artifact(dataset_id=dataset_id, version_id=vid, kind="temporal", payload=_json_safe(temp_rep))

        bi_rep = BusinessIntelligenceEngine().analyze(df, industry=industry)
        store.save_artifact(dataset_id=dataset_id, version_id=vid, kind="business", payload=_json_safe(bi_rep))

        adv_stats = AdvancedStatisticsEngine().analyze(df)
        store.save_artifact(dataset_id=dataset_id, version_id=vid, kind="advanced_stats", payload=_json_safe(adv_stats))

        trust_rep = DecisionStudioEngine().evaluate_reliability_and_trust(df, quality_report=quality_rep)
        store.save_artifact(dataset_id=dataset_id, version_id=vid, kind="trust", payload=_json_safe(trust_rep))

        return {"status": "completed", "dataset_id": dataset_id, "version_id": vid}

    # --- Health & Benchmarks ---
    @app.get("/api/v1/health")
    def health() -> dict[str, Any]:
        return {"status": "ok", "service": "DecisionIQ", "version": "2.0.0"}

    @app.get("/api/v1/benchmarks")
    def get_benchmarks() -> dict[str, Any]:
        bench_path = PROJECT_ROOT / "reports" / "benchmarks" / "cross_industry_profiling.json"
        if bench_path.is_file():
            return json.loads(bench_path.read_text(encoding="utf-8"))
        return {"status": "not_available", "datasets": []}

    # --- Projects ---
    @app.get("/api/v1/projects")
    def list_projects() -> list[dict[str, Any]]:
        uid = current_user.get()
        if uid:
            store.owned_project(uid, "proj_default")
        return store.list_projects(user_id=uid)

    @app.post("/api/v1/projects", status_code=201)
    def create_project(req: ProjectCreateRequest) -> dict[str, Any]:
        return store.create_project(name=req.name, industry=req.industry, description=req.description, user_id=require_user())

    # --- Datasets & Ingestion ---
    @app.get("/api/v1/datasets")
    def list_datasets(project_id: str | None = None) -> list[dict[str, Any]]:
        uid = current_user.get()
        if project_id == "proj_default" and uid:
            project_id = f"proj_user_{uid}"
        return store.list_datasets(project_id=project_id, user_id=uid)

    @app.get("/api/v1/datasets/{dataset_id}")
    def get_dataset(dataset_id: str) -> dict[str, Any]:
        ds = store.get_dataset(dataset_id)
        if not ds:
            raise HTTPException(status_code=404, detail="Dataset not found.")
        return ds

    @app.delete("/api/v1/datasets/{dataset_id}")
    def delete_dataset(dataset_id: str) -> dict[str, Any]:
        deleted = store.delete_dataset(dataset_id)
        if not deleted:
            raise HTTPException(status_code=404, detail="Dataset not found.")
        ml_artifacts_cache.pop(dataset_id, None)
        jobs.remove_dataset(dataset_id)
        return {"deleted": True, "dataset_id": dataset_id}

    @app.post("/api/v1/datasets/upload", status_code=201)
    def upload_dataset(
        file: UploadFile = File(...),
        project_id: str = Form("proj_default"),
        industry: str = Form("generic"),
        sheet_name: str | None = Form(None),
        auto_analyze: bool = Form(True),
    ) -> dict[str, Any]:
        uid = require_user()
        project_id = store.owned_project(uid, project_id)
        if not project_id:
            raise HTTPException(404, "Workspace not found.")
        if not file.filename or "/" in file.filename or "\\" in file.filename or any(ord(c) < 32 for c in file.filename) or len(file.filename) > 240:
            raise HTTPException(400, "Use a plain filename without paths.")
        raw_name = Path((file.filename or "upload.csv").replace("\\", "/")).name
        safe_name = re.sub(r"[^a-zA-Z0-9._\- ]+", "_", raw_name)[:240]
        ext = Path(safe_name).suffix.lower()
        loader = UniversalDataLoader(_get_config(industry))
        if ext not in loader.supported_formats:
            raise HTTPException(400, f"Unsupported file format: {ext}")

        def duplicate(existing: str):
            return HTTPException(409, {"code": "duplicate_dataset", "message":
                "This dataset is already in your workspace. Remove the existing copy to upload it again.",
                "dataset_id": existing})

        max_bytes = min(MAX_UPLOAD, int(loader.settings.get("max_file_size_mb", 250)) * MIB)
        with tempfile.TemporaryDirectory(prefix="diq-upload-") as directory:
            temp_path = Path(directory) / safe_name
            digest = hashlib.sha256()
            size = 0
            with temp_path.open("wb") as out_f:
                while chunk := file.file.read(1024 * 1024):
                    size += len(chunk)
                    if size > max_bytes:
                        raise HTTPException(413, "Uploaded file exceeds configured size limit.")
                    digest.update(chunk)
                    out_f.write(chunk)
            file_hash = digest.hexdigest()
            existing = store.find_duplicate(uid, file_hash)
            if existing:
                raise duplicate(existing)
            try:
                inspect_file(temp_path)
                df, meta = loader.load_universal(temp_path, sheet_name=sheet_name, preserve_raw=False, max_rows=MAX_ROWS + 1)
                validate_shape(*df.shape)
                if df.memory_usage(deep=True).sum() > 96 * MIB:
                    raise HTTPException(413, "Dataset exceeds memory budget.")
            except HTTPException:
                raise
            except Exception as exc:
                raise HTTPException(400, "Could not read this dataset. Check its format and contents.") from exc
            try:
                ds = store.register_dataset(project_id=project_id, name=safe_name, industry=industry, df=df,
                    schema_fingerprint=meta.schema_fingerprint, raw_data=temp_path.read_bytes(),
                    file_hash=file_hash, user_id=uid)
            except IntegrityError:
                existing = store.find_duplicate(uid, file_hash)
                if existing:
                    raise duplicate(existing) from None
                raise
        metadata = _json_safe(meta.to_dict())
        for key in ("file_path", "source_path", "archived_path"):
            if key in metadata:
                metadata[key] = None
        store.save_artifact(dataset_id=ds["id"], version_id=ds["active_version_id"], kind="ingestion_metadata", payload=metadata)
        if auto_analyze:
            _run_full_pipeline_sync(ds["id"], ds["active_version_id"])
        return {"dataset": store.get_dataset(ds["id"]), "metadata": metadata}

    @app.post("/api/v1/datasets/demo/{sample_key}", status_code=201)
    def load_demo_workspace(sample_key: str, run_pipeline: bool = True, background: bool = False) -> dict[str, Any]:
        if sample_key not in SAMPLE_DATASETS:
            raise HTTPException(status_code=404, detail=f"Unknown sample dataset '{sample_key}'.")
        spec = SAMPLE_DATASETS[sample_key]
        if not spec["path"].is_file():
            raise HTTPException(status_code=404, detail=f"Sample file missing on disk: {spec['path'].name}")

        storage_key = spec.get("storage_key", sample_key)
        demo_proj_id = f"proj_demo_{storage_key}"
        # Serialize registration and job submission so simultaneous visitors do not
        # launch duplicate heavy analyses on a memory-constrained instance.
        with demo_lock:
            store.ensure_default_project(demo_proj_id, f"Demo: {sample_key.title()}", spec["industry"], is_demo=True)
            existing = [d for d in store.list_datasets(project_id=demo_proj_id) if d["is_demo"]]
            if existing and not store.has_database_snapshot(existing[0]["id"]):
                # Re-create old filesystem-backed shared samples from packaged source.
                store.delete_dataset(existing[0]["id"])
                existing = []
            if existing:
                ds = existing[0]
            else:
                loader = UniversalDataLoader(_get_config(spec["industry"]))
                df, meta = loader.load_universal(spec["path"], preserve_raw=False)
                ds = store.register_dataset(
                    project_id=demo_proj_id,
                    name=spec["name"],
                    industry=spec["industry"],
                    df=df,
                    schema_fingerprint=meta.schema_fingerprint,
                    raw_path=meta.archived_path,
                    file_hash=meta.file_hash,
                    is_demo=True,
                    dataset_id=f"ds_demo_{storage_key}",
                )
                store.save_artifact(dataset_id=ds["id"], version_id=ds["active_version_id"], kind="ingestion_metadata", payload=_json_safe(meta.to_dict()))
                del df

            ds_id, version_id = ds["id"], ds["active_version_id"]
            result = {"dataset": store.get_dataset(ds_id), "demo_mode": True}
            # Trust is the terminal artifact; profiling alone can exist after an interrupted run.
            if run_pipeline and not store.get_latest_artifact(ds_id, "trust", version_id=version_id):
                active_job_id = demo_analysis_jobs.get(version_id)
                active_job = jobs.get(active_job_id) if active_job_id else None
                if active_job and active_job["status"] in {"pending", "running"}:
                    result["analysis_job"] = active_job
                elif background:
                    job = jobs.submit("full_analysis", lambda cb, ev: _run_full_pipeline_sync(ds_id, version_id, cb, ev))
                    demo_analysis_jobs[version_id] = job["job_id"]
                    result["analysis_job"] = job
                else:
                    _run_full_pipeline_sync(ds_id, version_id)
                    result["dataset"] = store.get_dataset(ds_id)
            return result

    @app.patch("/api/v1/datasets/{dataset_id}/industry")
    def update_industry(dataset_id: str, industry: str = Query(...)) -> dict[str, Any]:
        ds = store.get_dataset(dataset_id)
        if not ds:
            raise HTTPException(status_code=404, detail="Dataset not found.")
        store.update_dataset_industry(dataset_id, industry)
        return {"status": "updated", "dataset_id": dataset_id, "industry": industry}

    @app.post("/api/v1/datasets/{dataset_id}/analyze")
    def run_analysis_pipeline(dataset_id: str, background: bool = False, version_id: str | None = None) -> dict[str, Any]:
        ds = store.get_dataset(dataset_id)
        if not ds:
            raise HTTPException(status_code=404, detail="Dataset not found.")
        if background:
            return jobs.submit("full_analysis", lambda cb, ev: _run_full_pipeline_sync(dataset_id, version_id, cb, ev), owner_id=require_user(), dataset_id=dataset_id)
        return _run_full_pipeline_sync(dataset_id, version_id)

    # --- Dataset Explorer (Server-side Pagination, Sorting, Filtering, Column Inspector, Export) ---
    @app.get("/api/v1/datasets/{dataset_id}/preview")
    def preview_dataset(
        dataset_id: str,
        version_id: str | None = None,
        page: int = Query(1, ge=1),
        page_size: int = Query(50, ge=1, le=500),
        sort_by: str | None = None,
        sort_dir: str = "asc",
        search: str | None = None,
        filter_col: str | None = None,
        filter_val: str | None = None,
    ) -> dict[str, Any]:
        _, df = _get_dataset_and_df(dataset_id, version_id)
        work = df

        if filter_col and filter_col in work.columns and filter_val is not None and filter_val != "":
            work = work[work[filter_col].astype(str).str.contains(filter_val, case=False, na=False, regex=False)]

        if search and search.strip():
            term = search.strip()
            mask = pd.Series(False, index=work.index)
            for col in list(work.columns)[:20]:
                mask |= work[col].astype(str).str.contains(term, case=False, na=False, regex=False)
            work = work[mask]

        if sort_by and sort_by in work.columns:
            work = work.sort_values(by=sort_by, ascending=(sort_dir.lower() != "desc"), kind="mergesort", na_position="last")

        total_filtered = len(work)
        start = (page - 1) * page_size
        end = start + page_size
        page_df = work.iloc[start:end]

        records = []
        for idx, row in page_df.iterrows():
            rec: dict[str, Any] = {"_row_index": int(idx) if isinstance(idx, (int, np.integer)) else str(idx)}
            for c in page_df.columns:
                rec[str(c)] = _json_safe(row[c])
            records.append(rec)

        return {
            "total_rows": len(df),
            "filtered_rows": total_filtered,
            "page": page,
            "page_size": page_size,
            "total_pages": max(1, (total_filtered + page_size - 1) // page_size),
            "columns": [str(c) for c in df.columns],
            "dtypes": {str(c): str(df[c].dtype) for c in df.columns},
            "rows": records,
        }

    @app.get("/api/v1/datasets/{dataset_id}/columns/{column_name}/inspect")
    def inspect_column(dataset_id: str, column_name: str, version_id: str | None = None) -> dict[str, Any]:
        _, df = _get_dataset_and_df(dataset_id, version_id)
        if column_name not in df.columns:
            raise HTTPException(status_code=404, detail=f"Column '{column_name}' not found.")
        s = df[column_name]
        sem = SemanticClassifier().classify_column(df, column_name)
        is_num = pd.api.types.is_numeric_dtype(s) and not pd.api.types.is_bool_dtype(s)

        histogram = []
        quantiles = {}
        if is_num:
            vals = pd.to_numeric(s, errors="coerce").replace([np.inf, -np.inf], np.nan).dropna()
            if not vals.empty:
                counts, edges = np.histogram(vals.to_numpy(dtype=float), bins=min(15, max(5, int(vals.nunique()))))
                histogram = [
                    {"bin": f"{edges[i]:.2f}–{edges[i+1]:.2f}", "count": int(counts[i])}
                    for i in range(len(counts))
                ]
                quantiles = {
                    "min": round(float(vals.min()), 4),
                    "p25": round(float(vals.quantile(0.25)), 4),
                    "median": round(float(vals.median()), 4),
                    "p75": round(float(vals.quantile(0.75)), 4),
                    "p95": round(float(vals.quantile(0.95)), 4),
                    "p99": round(float(vals.quantile(0.99)), 4),
                    "max": round(float(vals.max()), 4),
                    "mean": round(float(vals.mean()), 4),
                    "std": round(float(vals.std(ddof=1)), 4) if len(vals) > 1 else 0.0,
                }
        else:
            vc = s.dropna().astype(str).value_counts().head(12)
            histogram = [{"bin": str(k), "count": int(v)} for k, v in vc.items()]

        return _json_safe({
            "column_name": column_name,
            "physical_dtype": str(s.dtype),
            "row_count": len(s),
            "missing_count": int(s.isna().sum()),
            "missing_pct": round(float(s.isna().mean() * 100), 2),
            "unique_count": int(s.nunique(dropna=True)),
            "semantic": sem,
            "quantiles": quantiles,
            "distribution": histogram,
            "sample_values": [_json_safe(v) for v in s.dropna().head(8).tolist()],
        })

    # --- Semantic Intelligence ---
    @app.get("/api/v1/datasets/{dataset_id}/semantic")
    def get_semantic(dataset_id: str, version_id: str | None = None) -> dict[str, Any]:
        ds, df = _get_dataset_and_df(dataset_id, version_id)
        overrides = (store.get_latest_artifact(dataset_id, "semantic_overrides") or {}).get("payload", {})
        res = SemanticClassifier(overrides=overrides).classify(df)
        store.save_artifact(dataset_id=dataset_id, version_id=ds["active_version_id"], kind="semantic", payload=_json_safe(res))
        return _json_safe(res)

    @app.put("/api/v1/datasets/{dataset_id}/semantic/overrides")
    def set_semantic_overrides(dataset_id: str, req: SemanticOverrideRequest) -> dict[str, Any]:
        ds, df = _get_dataset_and_df(dataset_id)
        store.save_artifact(dataset_id=dataset_id, version_id=ds["active_version_id"], kind="semantic_overrides", payload=req.overrides)
        res = SemanticClassifier(overrides=req.overrides).classify(df)
        store.save_artifact(dataset_id=dataset_id, version_id=ds["active_version_id"], kind="semantic", payload=_json_safe(res))
        return _json_safe(res)

    # --- Profiling, Quality, Contracts, Validation, Consistency, Transformations, Drift ---
    @app.get("/api/v1/datasets/{dataset_id}/profiling")
    def get_profiling(dataset_id: str, version_id: str | None = None) -> dict[str, Any]:
        ds, df = _get_dataset_and_df(dataset_id, version_id)
        vid = version_id or ds["active_version_id"]
        art = store.get_latest_artifact(dataset_id, "profiling", version_id=vid)
        if art:
            return art["payload"]
        rep = UniversalProfiler(_get_config(ds["industry"], df)).profile(df)
        store.save_artifact(dataset_id=dataset_id, version_id=vid, kind="profiling", payload=_json_safe(rep))
        return _json_safe(rep)

    @app.get("/api/v1/datasets/{dataset_id}/statistics")
    def get_advanced_statistics(dataset_id: str, version_id: str | None = None) -> dict[str, Any]:
        ds, df = _get_dataset_and_df(dataset_id, version_id)
        vid = version_id or ds["active_version_id"]
        art = store.get_latest_artifact(dataset_id, "advanced_stats", version_id=vid)
        if art:
            return art["payload"]
        res = AdvancedStatisticsEngine().analyze(df)
        store.save_artifact(dataset_id=dataset_id, version_id=vid, kind="advanced_stats", payload=_json_safe(res))
        return _json_safe(res)

    @app.get("/api/v1/datasets/{dataset_id}/quality")
    def get_quality(dataset_id: str, version_id: str | None = None) -> dict[str, Any]:
        ds, df = _get_dataset_and_df(dataset_id, version_id)
        vid = version_id or ds["active_version_id"]
        art = store.get_latest_artifact(dataset_id, "quality", version_id=vid)
        if art:
            return art["payload"]
        contract = _load_or_build_contract(dataset_id, df, ds["industry"])
        schema_rep = SchemaValidator(contract).validate(df)
        constraint_rep = ConstraintValidator(contract).validate(df)
        consistency_rep = DataConsistencyEngine().analyze(df, industry=ds["industry"])
        q = DataQualityEngine().evaluate(df, schema_report=schema_rep, constraint_report=constraint_rep, consistency_report=consistency_rep, primary_key=contract.primary_key)
        store.save_artifact(dataset_id=dataset_id, version_id=vid, kind="quality", payload=_json_safe(q))
        return _json_safe(q)

    @app.get("/api/v1/datasets/{dataset_id}/contract")
    def get_contract(dataset_id: str) -> dict[str, Any]:
        ds, df = _get_dataset_and_df(dataset_id)
        contract = _load_or_build_contract(dataset_id, df, ds["industry"])
        rule_set = _load_or_build_ruleset(dataset_id, ds["industry"], df)
        return {
            "contract": contract.model_dump(),
            "rule_set": rule_set.model_dump() if rule_set else None,
        }

    @app.put("/api/v1/datasets/{dataset_id}/contract")
    def save_contract(dataset_id: str, req: ContractUpdateRequest) -> dict[str, Any]:
        ds, _ = _get_dataset_and_df(dataset_id)
        try:
            contract = DatasetContract.model_validate(req.contract)
        except Exception as exc:
            raise HTTPException(status_code=422, detail="Invalid contract definition.") from exc
        store.save_artifact(dataset_id=dataset_id, version_id=ds["active_version_id"], kind="contract", payload=contract.model_dump())
        return {"status": "saved", "contract": contract.model_dump()}

    @app.put("/api/v1/datasets/{dataset_id}/rules")
    def save_rules(dataset_id: str, req: RuleSetUpdateRequest) -> dict[str, Any]:
        ds, _ = _get_dataset_and_df(dataset_id)
        try:
            rs = BusinessRuleSet.model_validate(req.rule_set)
        except Exception as exc:
            raise HTTPException(status_code=422, detail="Invalid rule set.") from exc
        store.save_artifact(dataset_id=dataset_id, version_id=ds["active_version_id"], kind="rule_set", payload=rs.model_dump(by_alias=True))
        return {"status": "saved", "rule_set": rs.model_dump()}

    @app.get("/api/v1/datasets/{dataset_id}/validation")
    def run_validation(dataset_id: str, version_id: str | None = None) -> dict[str, Any]:
        ds, df = _get_dataset_and_df(dataset_id, version_id)
        contract = _load_or_build_contract(dataset_id, df, ds["industry"])
        schema_rep = SchemaValidator(contract).validate(df)
        constraint_rep = ConstraintValidator(contract).validate(df)
        rule_set = _load_or_build_ruleset(dataset_id, ds["industry"], df)
        exc_mgr = _load_exception_manager(dataset_id)
        business_rep = (
            ContextualValidationEngine(rule_set, exc_mgr).validate(df)
            if rule_set and rule_set.rules
            else {"industry": ds["industry"], "status": "not_applicable", "summary": {"affected_rows": 0, "total_rows": len(df)}, "issues": [], "disposition_summary": {}, "contextual_events": []}
        )
        store.save_artifact(dataset_id=dataset_id, version_id=ds["active_version_id"], kind="validation", payload=_json_safe(business_rep))
        return _json_safe({
            "schema": schema_rep,
            "constraints": constraint_rep,
            "business_rules": business_rep,
        })

    @app.post("/api/v1/datasets/{dataset_id}/validation/exceptions", status_code=201)
    def add_rule_exception(dataset_id: str, req: RuleExceptionRequest) -> dict[str, Any]:
        ds, _ = _get_dataset_and_df(dataset_id)
        try:
            exc_obj = RuleException.model_validate({**req.model_dump(), "approved_by": require_user()})
        except ValueError:
            raise HTTPException(422, "Invalid rule exception or pattern.") from None
        store.save_artifact(
            dataset_id=dataset_id,
            version_id=ds["active_version_id"],
            kind="rule_exception",
            name=exc_obj.rule_id,
            payload=exc_obj.model_dump(),
            artifact_id=exc_obj.exception_id,
        )
        return exc_obj.model_dump()

    @app.get("/api/v1/datasets/{dataset_id}/consistency")
    def get_consistency(dataset_id: str, version_id: str | None = None) -> dict[str, Any]:
        ds, df = _get_dataset_and_df(dataset_id, version_id)
        res = DataConsistencyEngine().analyze(df, industry=ds["industry"])
        store.save_artifact(dataset_id=dataset_id, version_id=ds["active_version_id"], kind="consistency", payload=_json_safe(res))
        return _json_safe(res)

    @app.post("/api/v1/datasets/{dataset_id}/transform/preview")
    def preview_transform(dataset_id: str, req: TransformRequest) -> dict[str, Any]:
        _, df = _get_dataset_and_df(dataset_id)
        step = TransformationStep.model_validate(req.model_dump())
        return _json_safe(TransformationPipeline.preview(df, step))

    @app.post("/api/v1/datasets/{dataset_id}/transform/apply")
    def apply_transform(dataset_id: str, req: TransformRequest) -> dict[str, Any]:
        ds, df = _get_dataset_and_df(dataset_id)
        step = TransformationStep.model_validate(req.model_dump())
        new_df, history = TransformationPipeline.apply_recipe(df, [step])
        if new_df.empty:
            raise HTTPException(status_code=400, detail="Transformation would leave 0 rows.")
        active_ver = next((v for v in ds["versions"] if v["id"] == ds["active_version_id"]), None)
        prior_recipe = (active_ver or {}).get("recipe", [])
        new_ver = store.add_version(
            dataset_id,
            new_df,
            compute_schema_fingerprint(new_df),
            prior_recipe + [step.model_dump()],
            notes=f"{step.operation}: {step.reason or ', '.join(step.columns)}",
        )
        _run_full_pipeline_sync(dataset_id, new_ver["id"])
        return {"status": "applied", "version": new_ver, "summary": history[0]}

    @app.post("/api/v1/datasets/{dataset_id}/versions/{version_id}/rollback")
    def rollback_dataset_version(dataset_id: str, version_id: str) -> dict[str, Any]:
        try:
            ver = store.rollback_version(dataset_id, version_id)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail="Version not found.") from exc
        _run_full_pipeline_sync(dataset_id, version_id)
        return {"status": "rolled_back", "active_version": ver}

    @app.get("/api/v1/datasets/{dataset_id}/drift")
    def get_drift(dataset_id: str, baseline_version_id: str | None = None, current_version_id: str | None = None) -> dict[str, Any]:
        ds = store.get_dataset(dataset_id)
        if not ds:
            raise HTTPException(status_code=404, detail="Dataset not found.")
        versions = ds.get("versions", [])
        if len(versions) < 2 and not (baseline_version_id and current_version_id):
            return {
                "status": "not_applicable",
                "reason": "At least two dataset versions are required to evaluate version-to-version drift.",
                "versions_available": len(versions),
            }
        b_id = baseline_version_id or versions[0]["id"]
        c_id = current_version_id or versions[-1]["id"]
        b_df = store.load_dataframe(dataset_id, b_id)
        c_df = store.load_dataframe(dataset_id, c_id)
        res = compare_versions(b_df, c_df)
        res["status"] = "completed"
        res["baseline_version_id"] = b_id
        res["current_version_id"] = c_id
        return _json_safe(res)

    # --- Relationships, Anomalies, Temporal, Business, Diagnostics ---
    @app.get("/api/v1/datasets/{dataset_id}/relationships")
    def get_relationships(dataset_id: str, target_column: str | None = None, version_id: str | None = None) -> dict[str, Any]:
        ds, df = _get_dataset_and_df(dataset_id, version_id)
        if not target_column:
            art = store.get_latest_artifact(dataset_id, "relationships", version_id=version_id or ds["active_version_id"])
            if art:
                return art["payload"]
        cfg = _get_config(ds["industry"], df)
        excluded = cfg.get("profiling", {}).get("relationships", {}).get("excluded_columns", [])
        res = FeatureIntelligenceEngine().analyze(df, target_column=target_column, excluded_columns=excluded)
        store.save_artifact(dataset_id=dataset_id, version_id=ds["active_version_id"], kind="relationships", payload=_json_safe(res))
        return _json_safe(res)

    @app.get("/api/v1/datasets/{dataset_id}/anomalies")
    def get_anomalies(dataset_id: str, group_column: str | None = None, version_id: str | None = None) -> dict[str, Any]:
        ds, df = _get_dataset_and_df(dataset_id, version_id)
        if not group_column:
            art = store.get_latest_artifact(dataset_id, "anomalies", version_id=version_id or ds["active_version_id"])
            if art:
                return art["payload"]
        cfg = _get_config(ds["industry"], df)
        excluded = cfg.get("profiling", {}).get("outliers", {}).get("excluded_columns", [])
        res = AnomalyIntelligenceEngine().analyze(df, industry=ds["industry"], excluded_columns=excluded, group_column=group_column)
        store.save_artifact(dataset_id=dataset_id, version_id=ds["active_version_id"], kind="anomalies", payload=_json_safe(res))
        return _json_safe(res)

    @app.get("/api/v1/datasets/{dataset_id}/temporal")
    def get_temporal(dataset_id: str, date_column: str | None = None, value_column: str | None = None, freq: Literal["D", "W", "ME", "M", "MS", "W-MON", "W-SUN"] = "D") -> dict[str, Any]:
        ds, df = _get_dataset_and_df(dataset_id)
        if not (date_column or value_column) and freq == "D":
            art = store.get_latest_artifact(dataset_id, "temporal", version_id=ds["active_version_id"])
            if art:
                return art["payload"]
        res = TemporalIntelligenceEngine().analyze(df, date_column=date_column, value_column=value_column, freq=freq)
        store.save_artifact(dataset_id=dataset_id, version_id=ds["active_version_id"], kind="temporal", payload=_json_safe(res))
        return _json_safe(res)

    @app.get("/api/v1/datasets/{dataset_id}/business")
    def get_business_intelligence(dataset_id: str, version_id: str | None = None) -> dict[str, Any]:
        ds, df = _get_dataset_and_df(dataset_id, version_id)
        res = BusinessIntelligenceEngine().analyze(df, industry=ds["industry"])
        store.save_artifact(dataset_id=dataset_id, version_id=ds["active_version_id"], kind="business", payload=_json_safe(res))
        return _json_safe(res)

    @app.post("/api/v1/datasets/{dataset_id}/diagnostics")
    def run_diagnostics(dataset_id: str, req: DiagnosticRequest) -> dict[str, Any]:
        ds, df = _get_dataset_and_df(dataset_id)
        res = DiagnosticEngine().diagnose(df, metric_column=req.metric_column, dimension_column=req.dimension_column, date_column=req.date_column)
        store.save_artifact(dataset_id=dataset_id, version_id=ds["active_version_id"], kind="diagnostics", payload=_json_safe(res))
        return _json_safe(res)

    # --- Predictive Intelligence: ML Studio, Forecasting, Explainability ---
    @app.get("/api/v1/datasets/{dataset_id}/ml/feasibility")
    def check_ml_feasibility(dataset_id: str, target_column: str | None = None, date_column: str | None = None) -> dict[str, Any]:
        _, df = _get_dataset_and_df(dataset_id)
        return _json_safe(MLStudioEngine().assess_feasibility(df, target_column=target_column, date_column=date_column))

    @app.post("/api/v1/datasets/{dataset_id}/ml/train")
    def train_ml(dataset_id: str, req: MLTrainRequest) -> dict[str, Any]:
        ds, df = _get_dataset_and_df(dataset_id)
        res = MLStudioEngine().train_benchmark(
            df,
            target_column=req.target_column,
            excluded_columns=req.excluded_columns,
            date_column=req.date_column,
            business_objective=req.business_objective,
        )
        artifacts = res.pop("_artifacts", None)
        clean_res = _json_safe(res)
        store.save_artifact(dataset_id=dataset_id, version_id=ds["active_version_id"], kind="ml", name=req.target_column, payload=clean_res)
        if artifacts:
            if not read_only_demo.get():
                if len(ml_artifacts_cache) >= 4:
                    ml_artifacts_cache.pop(next(iter(ml_artifacts_cache), None), None)
                ml_artifacts_cache[dataset_id] = {"owner": require_user(), "version": ds["active_version_id"], "result": {**clean_res, "_artifacts": artifacts}}
            explain_res = ExplainabilityEngine().explain({**clean_res, "_artifacts": artifacts}, sensitive_column=req.sensitive_column)
            store.save_artifact(dataset_id=dataset_id, version_id=ds["active_version_id"], kind="explainability", payload=_json_safe(explain_res))
        return clean_res

    @app.post("/api/v1/datasets/{dataset_id}/ml/unsupervised")
    def run_unsupervised(dataset_id: str, req: UnsupervisedRequest) -> dict[str, Any]:
        ds, df = _get_dataset_and_df(dataset_id)
        res = MLStudioEngine().run_unsupervised(df, n_clusters=req.n_clusters, excluded_columns=req.excluded_columns)
        clean = _json_safe(res)
        store.save_artifact(dataset_id=dataset_id, version_id=ds["active_version_id"], kind="unsupervised", payload=clean)
        return clean

    @app.get("/api/v1/datasets/{dataset_id}/ml/experiments")
    def list_ml_experiments(dataset_id: str) -> list[dict[str, Any]]:
        return store.list_artifacts(dataset_id, kind="ml")

    @app.get("/api/v1/datasets/{dataset_id}/ml/explain")
    def get_explainability(dataset_id: str, row_index: int = 0, sensitive_column: str | None = None) -> dict[str, Any]:
        ds, _ = _get_dataset_and_df(dataset_id)
        cached = ml_artifacts_cache.get(dataset_id)
        if cached and cached["owner"] == current_user.get() and cached["version"] == ds["active_version_id"] and (row_index != 0 or sensitive_column):
            res = ExplainabilityEngine().explain(cached["result"], row_index=row_index, sensitive_column=sensitive_column)
            clean = _json_safe(res)
            store.save_artifact(dataset_id=dataset_id, version_id=ds["active_version_id"], kind="explainability", payload=clean)
            return clean
        art = store.get_latest_artifact(dataset_id, "explainability", version_id=ds["active_version_id"])
        if art:
            return art["payload"]
        return {"status": "not_applicable", "reason": "Train a supervised ML model first to inspect SHAP/permutation explanations."}

    @app.post("/api/v1/datasets/{dataset_id}/forecast")
    def run_forecast(dataset_id: str, req: ForecastRequest) -> dict[str, Any]:
        ds, df = _get_dataset_and_df(dataset_id)
        res = ForecastingEngine().forecast(df, date_column=req.date_column, value_column=req.value_column, freq=req.freq, horizon=req.horizon)
        clean = _json_safe(res)
        store.save_artifact(dataset_id=dataset_id, version_id=ds["active_version_id"], kind="forecast", payload=clean)
        return clean

    # --- Prescriptive Decision Studio, Optimization & Trust Gates ---
    @app.post("/api/v1/datasets/{dataset_id}/decision/simulate")
    def simulate_decision(dataset_id: str, req: ScenarioRequest) -> dict[str, Any]:
        ds, df = _get_dataset_and_df(dataset_id)
        res = DecisionStudioEngine().simulate_what_if(
            df,
            industry=ds["industry"],
            scenario_type=req.scenario_type,
            demand_change_pct=req.demand_change_pct,
            price_change_pct=req.price_change_pct,
            cost_change_pct=req.cost_change_pct,
            return_reduction_pct=req.return_reduction_pct,
            budget_limit=req.budget_limit,
            unit_cost_ratio=req.unit_cost_ratio,
            risk_tolerance=req.risk_tolerance,
        )
        clean = _json_safe(res)
        store.save_artifact(dataset_id=dataset_id, version_id=ds["active_version_id"], kind="decision", payload=clean)
        return clean

    @app.post("/api/v1/datasets/{dataset_id}/decision/optimize")
    def optimize_decision(dataset_id: str, req: OptimizeRequest) -> dict[str, Any]:
        if req.min_share_per_segment > req.max_share_per_segment:
            raise HTTPException(422, "Minimum share must not exceed maximum share.")
        ds, df = _get_dataset_and_df(dataset_id)
        res = DecisionStudioEngine().optimize_allocation(
            df,
            group_col=req.group_col,
            value_col=req.value_col,
            total_budget=req.total_budget,
            max_share_per_segment=req.max_share_per_segment,
            min_share_per_segment=req.min_share_per_segment,
        )
        clean = _json_safe(res)
        store.save_artifact(dataset_id=dataset_id, version_id=ds["active_version_id"], kind="optimization", payload=clean)
        return clean

    @app.get("/api/v1/datasets/{dataset_id}/decision/trust")
    def evaluate_trust(dataset_id: str, min_quality_score: float = 80.0, max_missing_pct: float = 15.0) -> dict[str, Any]:
        ds, df = _get_dataset_and_df(dataset_id)
        ctx = _collect_context(dataset_id, ds["active_version_id"])
        res = DecisionStudioEngine().evaluate_reliability_and_trust(
            df,
            quality_report=ctx.get("quality"),
            ml_report=ctx.get("ml"),
            scenario_report=ctx.get("decision"),
            min_quality_score=min_quality_score,
            max_missing_pct=max_missing_pct,
        )
        clean = _json_safe(res)
        store.save_artifact(dataset_id=dataset_id, version_id=ds["active_version_id"], kind="trust", payload=clean)
        return clean

    # --- AI Analyst & Reporting ---
    @app.post("/api/v1/datasets/{dataset_id}/ai/query")
    def ai_query(dataset_id: str, req: AIQueryRequest) -> dict[str, Any]:
        ds, df = _get_dataset_and_df(dataset_id)
        ctx = _collect_context(dataset_id, ds["active_version_id"])
        res = AIAnalystEngine().answer(req.question, df=df, context=ctx)
        if res.get("mode") in {"security_guard", "sql_error"}:
            LOG.warning("analyst_request_rejected mode=%s", res["mode"])
        return _json_safe(res)

    @app.post("/api/v1/datasets/{dataset_id}/reports/export")
    def export_report(dataset_id: str, req: ReportRequest):
        ds, df = _get_dataset_and_df(dataset_id)
        ctx = _collect_context(dataset_id, ds["active_version_id"])
        payload = ReportGenerator.build_report_payload(
            req.audience,
            dataset_name=ds["name"],
            industry=ds["industry"],
            row_count=len(df),
            column_count=len(df.columns),
            context=ctx,
        )
        if req.format == "json":
            return _json_safe(payload)
        raw_bytes, media_type, ext = ReportGenerator.export_bytes(payload, req.format)
        filename = f"decisioniq_{req.audience}_{dataset_id}.{ext}"
        return Response(
            content=raw_bytes,
            media_type=media_type,
            headers={"Content-Disposition": f'attachment; filename="{filename}"'},
        )

    # --- Saved Views & Background Jobs ---
    @app.get("/api/v1/datasets/{dataset_id}/views")
    def list_saved_views(dataset_id: str) -> list[dict[str, Any]]:
        return store.list_artifacts(dataset_id, kind="saved_view")

    @app.post("/api/v1/datasets/{dataset_id}/views", status_code=201)
    def save_view(dataset_id: str, req: SavedViewRequest) -> dict[str, Any]:
        ds, _ = _get_dataset_and_df(dataset_id)
        aid = store.save_artifact(dataset_id=dataset_id, version_id=ds["active_version_id"], kind="saved_view", name=req.name, payload={"page": req.page, "state": req.state})
        return {"id": aid, "name": req.name, "page": req.page, "state": req.state}

    @app.get("/api/v1/jobs")
    def list_jobs() -> list[dict[str, Any]]:
        return jobs.list_jobs(owner_id=current_user.get())

    @app.get("/api/v1/jobs/{job_id}")
    def get_job(job_id: str) -> dict[str, Any]:
        j = jobs.get(job_id, owner_id=current_user.get())
        if not j:
            raise HTTPException(status_code=404, detail="Job not found.")
        return j

    @app.post("/api/v1/jobs/{job_id}/cancel")
    def cancel_job(job_id: str) -> dict[str, Any]:
        ok = jobs.cancel(job_id, owner_id=require_user())
        if not ok:
            raise HTTPException(status_code=404, detail="Job not found.")
        return {"status": "cancelled", "job_id": job_id}

    # Serve the built frontend when present. The Next.js static export takes priority.
    for candidate in (PROJECT_ROOT / "frontend-next" / "out", PROJECT_ROOT / "frontend" / "dist"):
        if candidate.is_dir():
            app.mount("/", StaticFiles(directory=str(candidate), html=True), name="frontend")
            break

    return app


app = create_app()

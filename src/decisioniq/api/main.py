"""FastAPI application exposing DecisionIQ Universal Data Intelligence & Decision Engineering APIs."""

from __future__ import annotations

import json
import os
import re
import time
import uuid
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
import yaml
from fastapi import FastAPI, File, Form, HTTPException, Query, Response, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field

try:
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    pass

from decisioniq.ai import AIAnalystEngine
from decisioniq.analytics import (
    ANALYTICAL_SCHEMA_VERSION,
    AnalyticalCatalog,
    AnalyticalRecord,
    AnalyticalTable,
    table_to_csv,
)
from decisioniq.analytics import builders as analytics_builders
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
from decisioniq.transformation import TransformationPipeline, TransformationStep
from decisioniq.utils.config import PROJECT_ROOT, load_config, load_industry_config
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
    name: str = Field(min_length=1, max_length=120)
    industry: str = "generic"
    description: str = ""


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
    n_clusters: int = 4
    excluded_columns: list[str] = Field(default_factory=list)


class ForecastRequest(BaseModel):
    date_column: str
    value_column: str | None = None
    freq: str = "D"
    horizon: int = 14


class ScenarioRequest(BaseModel):
    scenario_type: str | None = None
    demand_change_pct: float = 0.0
    price_change_pct: float = 0.0
    cost_change_pct: float = 0.0
    return_reduction_pct: float = 0.0
    budget_limit: float = 100_000.0
    unit_cost_ratio: float = 0.65
    risk_tolerance: float = 0.1


class OptimizeRequest(BaseModel):
    group_col: str | None = None
    value_col: str | None = None
    total_budget: float = 100_000.0
    max_share_per_segment: float = 0.45
    min_share_per_segment: float = 0.05


class AIQueryRequest(BaseModel):
    question: str = Field(min_length=1)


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
) -> FastAPI:
    app = FastAPI(
        title="DecisionIQ Universal Data Intelligence API",
        version="2.0.0",
        description="Universal Data Intelligence & Decision Engineering Platform — From Untrusted Data to Trusted Decisions.",
    )

    cors_origins = os.getenv("DECISIONIQ_CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000,http://localhost:5175,http://127.0.0.1:5175,http://localhost:5173,http://127.0.0.1:5173,http://localhost:8000,http://127.0.0.1:8000").split(",")
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[o.strip() for o in cors_origins if o.strip()],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    store = WorkspaceStore(db_path=db_path, processed_dir=processed_dir)
    store.ensure_default_project("proj_default", "Workspace", "generic", is_demo=False)
    jobs = JobManager(max_workers=3)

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
            "name": "Online Retail II Transactions (Demo)",
            "path": PROJECT_ROOT / "data" / "external" / "retail" / "online_retail_II.xlsx",
            "industry": "retail",
        },
        "synthetic": {
            "name": "Synthetic Transactions Sample (Demo)",
            "path": PROJECT_ROOT / "data" / "synthetic" / "sample_transactions.csv",
            "industry": "generic",
        },
    }

    def _get_dataset_and_df(dataset_id: str, version_id: str | None = None) -> tuple[dict[str, Any], pd.DataFrame]:
        ds = store.get_dataset(dataset_id)
        if not ds:
            raise HTTPException(status_code=404, detail=f"Dataset '{dataset_id}' not found.")
        try:
            df = store.load_dataframe(dataset_id, version_id=version_id)
        except FileNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        return ds, df

    def _get_config(industry: str) -> dict[str, Any]:
        if industry in {"retail", "banking", "manufacturing"}:
            return load_industry_config(industry)
        return load_config()

    def _load_or_build_contract(dataset_id: str, df: pd.DataFrame, industry: str) -> DatasetContract:
        saved = store.get_latest_artifact(dataset_id, "contract")
        if saved:
            return DatasetContract.model_validate(saved["payload"])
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

    def _load_or_build_ruleset(dataset_id: str, industry: str) -> BusinessRuleSet | None:
        saved = store.get_latest_artifact(dataset_id, "rule_set")
        if saved:
            return BusinessRuleSet.model_validate(saved["payload"])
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
        cfg = _get_config(industry)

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
        rule_set = _load_or_build_ruleset(dataset_id, industry)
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
        return store.list_projects()

    @app.post("/api/v1/projects", status_code=201)
    def create_project(req: ProjectCreateRequest) -> dict[str, Any]:
        return store.create_project(name=req.name, industry=req.industry, description=req.description)

    # --- Datasets & Ingestion ---
    @app.get("/api/v1/datasets")
    def list_datasets(project_id: str | None = None) -> list[dict[str, Any]]:
        return store.list_datasets(project_id=project_id)

    @app.get("/api/v1/datasets/{dataset_id}")
    def get_dataset(dataset_id: str) -> dict[str, Any]:
        ds = store.get_dataset(dataset_id)
        if not ds:
            raise HTTPException(status_code=404, detail="Dataset not found.")
        return ds

    @app.post("/api/v1/datasets/upload", status_code=201)
    async def upload_dataset(
        file: UploadFile = File(...),
        project_id: str = Form("proj_default"),
        industry: str = Form("generic"),
        sheet_name: str | None = Form(None),
        auto_analyze: bool = Form(True),
    ) -> dict[str, Any]:
        raw_name = Path(file.filename or "upload.csv").name
        safe_name = re.sub(r"[^a-zA-Z0-9._\- ]+", "_", raw_name)
        ext = Path(safe_name).suffix.lower()
        loader = UniversalDataLoader(_get_config(industry))
        if ext not in loader.supported_formats:
            raise HTTPException(status_code=400, detail=f"Unsupported file format: {ext}")

        upload_dir = PROJECT_ROOT / "data" / "raw" / "uploads"
        upload_dir.mkdir(parents=True, exist_ok=True)
        temp_path = upload_dir / f"{uuid.uuid4().hex}_{safe_name}"

        max_bytes = int(loader.settings.get("max_file_size_mb", 250)) * 1024 * 1024
        size = 0
        with temp_path.open("wb") as out_f:
            while chunk := await file.read(1024 * 1024):
                size += len(chunk)
                if size > max_bytes:
                    out_f.close()
                    temp_path.unlink(missing_ok=True)
                    raise HTTPException(status_code=413, detail="Uploaded file exceeds configured size limit.")
                out_f.write(chunk)

        try:
            df, meta = loader.load_universal(temp_path, sheet_name=sheet_name)
        except Exception as exc:
            temp_path.unlink(missing_ok=True)
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        store.ensure_default_project(project_id)
        ds = store.register_dataset(
            project_id=project_id,
            name=safe_name,
            industry=industry,
            df=df,
            schema_fingerprint=meta.schema_fingerprint,
            raw_path=meta.archived_path,
            file_hash=meta.file_hash,
            is_demo=False,
        )
        store.save_artifact(dataset_id=ds["id"], version_id=ds["active_version_id"], kind="ingestion_metadata", payload=_json_safe(meta.to_dict()))
        if auto_analyze:
            _run_full_pipeline_sync(ds["id"], ds["active_version_id"])
        return {"dataset": store.get_dataset(ds["id"]), "metadata": _json_safe(meta.to_dict())}

    @app.post("/api/v1/datasets/demo/{sample_key}", status_code=201)
    def load_demo_workspace(sample_key: str, run_pipeline: bool = True) -> dict[str, Any]:
        if sample_key not in SAMPLE_DATASETS:
            raise HTTPException(status_code=404, detail=f"Unknown sample dataset '{sample_key}'.")
        spec = SAMPLE_DATASETS[sample_key]
        if not spec["path"].is_file():
            raise HTTPException(status_code=404, detail=f"Sample file missing on disk: {spec['path'].name}")

        demo_proj_id = f"proj_demo_{sample_key}"
        store.ensure_default_project(demo_proj_id, f"Demo: {sample_key.title()}", spec["industry"], is_demo=True)

        existing = [d for d in store.list_datasets(project_id=demo_proj_id) if d["is_demo"]]
        if existing:
            ds = existing[0]
            if run_pipeline and not store.get_latest_artifact(ds["id"], "profiling"):
                _run_full_pipeline_sync(ds["id"], ds["active_version_id"])
            return {"dataset": store.get_dataset(ds["id"]), "demo_mode": True}

        loader = UniversalDataLoader(_get_config(spec["industry"]))
        df, meta = loader.load_universal(spec["path"])
        ds = store.register_dataset(
            project_id=demo_proj_id,
            name=spec["name"],
            industry=spec["industry"],
            df=df,
            schema_fingerprint=meta.schema_fingerprint,
            raw_path=meta.archived_path,
            file_hash=meta.file_hash,
            is_demo=True,
            dataset_id=f"ds_demo_{sample_key}",
        )
        store.save_artifact(dataset_id=ds["id"], version_id=ds["active_version_id"], kind="ingestion_metadata", payload=_json_safe(meta.to_dict()))
        if run_pipeline:
            _run_full_pipeline_sync(ds["id"], ds["active_version_id"])
        return {"dataset": store.get_dataset(ds["id"]), "demo_mode": True}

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
            return jobs.submit("full_analysis", lambda cb, ev: _run_full_pipeline_sync(dataset_id, version_id, cb, ev))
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
        distribution_bins: list[dict[str, Any]] = []
        quantiles = {}
        missing_count = int(s.isna().sum())
        row_count = len(s)
        if is_num:
            vals = pd.to_numeric(s, errors="coerce").replace([np.inf, -np.inf], np.nan).dropna()
            if not vals.empty:
                # Backend aggregation: the browser receives at most 15 bins, even for 500k+ rows.
                counts, edges = np.histogram(vals.to_numpy(dtype=float), bins=min(15, max(5, int(vals.nunique()))))
                histogram = [
                    {"bin": f"{edges[i]:.2f}–{edges[i+1]:.2f}", "count": int(counts[i])}
                    for i in range(len(counts))
                ]
                distribution_bins = [
                    {
                        "index": i,
                        "label": f"{edges[i]:.2f}–{edges[i+1]:.2f}",
                        "lower": float(edges[i]),
                        "upper": float(edges[i + 1]),
                        "count": int(counts[i]),
                        "percentage": round(float(counts[i]) / max(1, len(vals)) * 100, 4),
                    }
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
                distribution_metadata: dict[str, Any] = {
                    "kind": "histogram",
                    "method": "numpy.histogram_equal_width",
                    "bins": int(len(counts)),
                    "bin_edges": [float(edge) for edge in edges],
                    "observations": int(len(vals)),
                    "total_rows": row_count,
                    "missing_rows": missing_count,
                    "sampled": False,
                    "note": "Histogram computed on all finite values in the backend.",
                }
                distribution_bins = _json_safe(distribution_bins)
                distribution_metadata = _json_safe(distribution_metadata)
            else:
                distribution_metadata = {
                    "kind": "histogram",
                    "method": "numpy.histogram_equal_width",
                    "bins": 0,
                    "bin_edges": [],
                    "observations": 0,
                    "total_rows": row_count,
                    "missing_rows": missing_count,
                    "sampled": False,
                    "note": "No finite numeric values are available.",
                }
        else:
            all_counts = s.dropna().astype(str).value_counts()
            vc = all_counts.head(12)
            histogram = [{"bin": str(k), "count": int(v)} for k, v in vc.items()]
            total_observed = int(all_counts.sum())
            distribution_bins = _json_safe([
                {
                    "index": i,
                    "label": str(k),
                    "lower": None,
                    "upper": None,
                    "count": int(v),
                    "percentage": round(int(v) / max(1, total_observed) * 100, 4),
                }
                for i, (k, v) in enumerate(vc.items())
            ])
            other_count = int(all_counts.iloc[12:].sum()) if len(all_counts) > 12 else 0
            distribution_metadata = _json_safe({
                "kind": "categorical",
                "method": "frequency_count",
                "categories_total": int(len(all_counts)),
                "categories_shown": int(len(vc)),
                "truncated": bool(len(all_counts) > 12),
                "other_count": other_count,
                "observations": total_observed,
                "total_rows": row_count,
                "missing_rows": missing_count,
                "sampled": False,
                "note": "Top 12 categories by non-null frequency; other categories are counted in other_count.",
            })

        return _json_safe({
            "column_name": column_name,
            "physical_dtype": str(s.dtype),
            "row_count": row_count,
            "missing_count": missing_count,
            "missing_pct": round(float(s.isna().mean() * 100), 2),
            "unique_count": int(s.nunique(dropna=True)),
            "semantic": sem,
            "quantiles": quantiles,
            "distribution": histogram,
            "distribution_bins": distribution_bins,
            "distribution_metadata": distribution_metadata,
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
        rep = UniversalProfiler(_get_config(ds["industry"])).profile(df)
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
        rule_set = _load_or_build_ruleset(dataset_id, ds["industry"])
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
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        store.save_artifact(dataset_id=dataset_id, version_id=ds["active_version_id"], kind="contract", payload=contract.model_dump())
        return {"status": "saved", "contract": contract.model_dump()}

    @app.put("/api/v1/datasets/{dataset_id}/rules")
    def save_rules(dataset_id: str, req: RuleSetUpdateRequest) -> dict[str, Any]:
        ds, _ = _get_dataset_and_df(dataset_id)
        try:
            rs = BusinessRuleSet.model_validate(req.rule_set)
        except Exception as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        store.save_artifact(dataset_id=dataset_id, version_id=ds["active_version_id"], kind="rule_set", payload=rs.model_dump(by_alias=True))
        return {"status": "saved", "rule_set": rs.model_dump()}

    @app.get("/api/v1/datasets/{dataset_id}/validation")
    def run_validation(dataset_id: str, version_id: str | None = None) -> dict[str, Any]:
        ds, df = _get_dataset_and_df(dataset_id, version_id)
        contract = _load_or_build_contract(dataset_id, df, ds["industry"])
        schema_rep = SchemaValidator(contract).validate(df)
        constraint_rep = ConstraintValidator(contract).validate(df)
        rule_set = _load_or_build_ruleset(dataset_id, ds["industry"])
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
        exc_obj = RuleException.model_validate(req.model_dump())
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
            raise HTTPException(status_code=404, detail=str(exc)) from exc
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
        cfg = _get_config(ds["industry"])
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
        cfg = _get_config(ds["industry"])
        excluded = cfg.get("profiling", {}).get("outliers", {}).get("excluded_columns", [])
        res = AnomalyIntelligenceEngine().analyze(df, industry=ds["industry"], excluded_columns=excluded, group_column=group_column)
        store.save_artifact(dataset_id=dataset_id, version_id=ds["active_version_id"], kind="anomalies", payload=_json_safe(res))
        return _json_safe(res)

    @app.get("/api/v1/datasets/{dataset_id}/temporal")
    def get_temporal(dataset_id: str, date_column: str | None = None, value_column: str | None = None, freq: str = "D") -> dict[str, Any]:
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
            ml_artifacts_cache[dataset_id] = {"result": {**clean_res, "_artifacts": artifacts}}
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
        if cached and (row_index != 0 or sensitive_column):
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
        return jobs.list_jobs()

    @app.get("/api/v1/jobs/{job_id}")
    def get_job(job_id: str) -> dict[str, Any]:
        j = jobs.get(job_id)
        if not j:
            raise HTTPException(status_code=404, detail="Job not found.")
        return j

    @app.post("/api/v1/jobs/{job_id}/cancel")
    def cancel_job(job_id: str) -> dict[str, Any]:
        ok = jobs.cancel(job_id)
        if not ok:
            raise HTTPException(status_code=404, detail="Job not found.")
        return {"status": "cancelled", "job_id": job_id}

    # --- Canonical Analytical Contracts & BI-ready exports (Phase 3) ---
    # Additive endpoints. Existing /api/v1 endpoints remain unchanged and backward compatible.
    analytical_entity_ids = {definition.id for definition in analytics_builders.ENTITY_DEFINITIONS}

    def _analytics_table(dataset_id: str, entity: str, version_id: str | None, endpoint_path: str) -> AnalyticalTable:
        ds = store.get_dataset(dataset_id)
        if not ds:
            raise HTTPException(status_code=404, detail=f"Dataset '{dataset_id}' not found.")
        if entity not in analytical_entity_ids:
            raise HTTPException(status_code=404, detail=f"Unknown analytical entity '{entity}'.")
        vid = version_id or ds.get("active_version_id")
        dataset_name = ds.get("name")
        analysis_id = f"{entity}:{dataset_id}:{vid}"

        if entity == "dataset_profile":
            profiling = get_profiling(dataset_id, version_id)
            quality_art = store.get_latest_artifact(dataset_id, "quality", version_id=vid)
            quality_payload = quality_art.get("payload") if quality_art else None
            return analytics_builders.build_dataset_profile(
                dataset=ds, profiling=profiling, quality=quality_payload, endpoint=endpoint_path, analysis_id=analysis_id, version_id=vid
            )
        if entity == "column_statistics":
            profiling = get_profiling(dataset_id, version_id)
            return analytics_builders.build_column_statistics(dataset=ds, profiling=profiling, endpoint=endpoint_path, analysis_id=analysis_id, version_id=vid)
        if entity == "missing_values":
            profiling = get_profiling(dataset_id, version_id)
            return analytics_builders.build_missing_values(dataset=ds, profiling=profiling, endpoint=endpoint_path, analysis_id=analysis_id, version_id=vid)
        if entity == "quality_dimensions":
            quality = get_quality(dataset_id, version_id)
            return analytics_builders.build_quality_dimensions(dataset=ds, quality=quality, endpoint=endpoint_path, analysis_id=analysis_id, version_id=vid)
        if entity == "validation_findings":
            validation = run_validation(dataset_id, version_id)
            return analytics_builders.build_validation_findings(dataset=ds, validation=validation, endpoint=endpoint_path, analysis_id=analysis_id, version_id=vid)
        if entity == "correlations":
            relationships = get_relationships(dataset_id, version_id=version_id)
            return analytics_builders.build_correlations(dataset=ds, relationships=relationships, endpoint=endpoint_path, analysis_id=analysis_id, version_id=vid)
        if entity == "anomaly_summary":
            anomalies = get_anomalies(dataset_id, version_id=version_id)
            return analytics_builders.build_anomaly_summary(dataset=ds, anomalies=anomalies, endpoint=endpoint_path, analysis_id=analysis_id, version_id=vid)
        if entity == "temporal_analysis":
            temporal = get_temporal(dataset_id)
            return analytics_builders.build_temporal_analysis(dataset=ds, temporal=temporal, endpoint=endpoint_path, analysis_id=analysis_id)
        if entity == "decision_sensitivity":
            artifact = store.get_latest_artifact(dataset_id, "decision", version_id=vid)
            if not artifact:
                return analytics_builders.unavailable_table(
                    entity=entity, dataset_id=dataset_id, dataset_name=dataset_name, version_id=vid,
                    endpoint=endpoint_path, reason="Run a decision simulation first to create decision sensitivity results.",
                )
            return analytics_builders.build_decision_sensitivity(dataset=ds, artifact=artifact, endpoint=endpoint_path)
        if entity == "decision_allocation":
            artifact = store.get_latest_artifact(dataset_id, "optimization", version_id=vid)
            if not artifact:
                return analytics_builders.unavailable_table(
                    entity=entity, dataset_id=dataset_id, dataset_name=dataset_name, version_id=vid,
                    endpoint=endpoint_path, reason="Run LP budget optimization first to create allocation results.",
                )
            return analytics_builders.build_decision_allocation(dataset=ds, artifact=artifact, endpoint=endpoint_path)
        if entity == "decision_trust":
            artifact = store.get_latest_artifact(dataset_id, "trust", version_id=vid)
            if not artifact:
                artifact = {"id": None, "version_id": vid, "created_at": None, "payload": evaluate_trust(dataset_id)}
            return analytics_builders.build_decision_trust(dataset=ds, artifact=artifact, endpoint=endpoint_path)
        if entity == "ml_experiments":
            artifacts = store.list_artifacts(dataset_id, kind="ml")
            return analytics_builders.build_ml_experiments(dataset=ds, artifacts=artifacts, endpoint=endpoint_path)
        raise HTTPException(status_code=404, detail=f"Unknown analytical entity '{entity}'.")

    @app.get("/api/v1/datasets/{dataset_id}/analytics/catalog")
    def get_analytics_catalog(dataset_id: str) -> dict[str, Any]:
        ds = store.get_dataset(dataset_id)
        if not ds:
            raise HTTPException(status_code=404, detail=f"Dataset '{dataset_id}' not found.")
        catalog = AnalyticalCatalog(dataset_id=dataset_id, entities=analytics_builders.ENTITY_DEFINITIONS)
        return catalog.model_dump(mode="json")

    @app.get("/api/v1/datasets/{dataset_id}/analytics/schema")
    def get_analytics_schema(dataset_id: str) -> dict[str, Any]:
        ds = store.get_dataset(dataset_id)
        if not ds:
            raise HTTPException(status_code=404, detail=f"Dataset '{dataset_id}' not found.")
        return {
            "schema_version": ANALYTICAL_SCHEMA_VERSION,
            "models": {
                "AnalyticalRecord": AnalyticalRecord.model_json_schema(),
                "AnalyticalTable": AnalyticalTable.model_json_schema(),
            },
        }

    @app.get("/api/v1/datasets/{dataset_id}/analytics/entities/{entity}")
    def get_analytics_entity(
        dataset_id: str,
        entity: str,
        version_id: str | None = None,
        fmt: str = Query("json", alias="format", pattern="^(json|csv)$"),
    ) -> Any:
        endpoint_path = f"/api/v1/datasets/{dataset_id}/analytics/entities/{entity}"
        table = _analytics_table(dataset_id, entity, version_id, endpoint_path)
        if fmt == "csv":
            filename = f"decisioniq_{dataset_id}_{entity}.csv"
            return Response(
                content=table_to_csv(table),
                media_type="text/csv; charset=utf-8",
                headers={"Content-Disposition": f'attachment; filename="{filename}"'},
            )
        return table.model_dump(mode="json")

    # Serve the built frontend when present. The Next.js static export takes priority.
    for candidate in (PROJECT_ROOT / "frontend-next" / "out",):
        if candidate.is_dir():
            app.mount("/", StaticFiles(directory=str(candidate), html=True), name="frontend")
            break

    return app


app = create_app()

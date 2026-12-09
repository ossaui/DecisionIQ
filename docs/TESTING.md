# DecisionIQ — Testing & Verification Guide

## Automated Test Suite

Run all backend unit, regression, security, and FastAPI end-to-end tests:

```powershell
.\.venv\Scripts\python.exe -m pytest tests -v
```

### Coverage Areas
- `tests/test_ingestion.py` & `tests/test_platform_engines.py`: CSV/Excel/Parquet/JSON/SQLite ingestion, delimiter/encoding/header detection, raw preservation.
- `tests/test_config.py`: Config validation and industry override merging.
- `tests/test_profiling.py`, `tests/test_advanced_profiling.py`, `tests/test_universal_profiler.py`: 7 statistical/structural profiling engines, JSON strictness, fault isolation.
- `tests/test_contracts.py`, `tests/test_schema.py`, `tests/test_constraints.py`, `tests/test_retail_contextual_and_schema.py`: Contract validation, mixed Excel string/int identifiers, RET001/RET002 contextual triage, rule exceptions & audit trail.
- `tests/test_drift.py`: Schema, missingness, and distribution drift checks.
- `tests/test_platform_engines.py`: Semantic classifier, consistency & reversible transforms, advanced stats, feature intelligence, anomalies, temporal intelligence, BI KPIs, diagnostics, ML feasibility/training/forecasting/explainability, LP optimization, Monte Carlo simulation, trust gates, AI SQL firewall, and PDF/HTML/JSON/CSV/XLSX reports.
- `tests/test_api_e2e.py`: Full REST API lifecycle, persistence, security rejection (unsafe extensions, SQL guardrails), and edge cases (all-null/constant columns).

## Frontend Build & Browser Verification

```powershell
cd frontend
npm run build
```

Browser verification exercises the running FastAPI + React application across overview, dataset upload/demo switching, Dataset Explorer pagination/sorting/inspection, Contract Builder, Transformation preview/apply/rollback, Relationships heatmap, ML Studio, Decision Studio, AI Analyst, and Report downloads with zero console/network errors.

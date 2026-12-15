# DecisionIQ — Testing & Verification Guide

## Automated Test Suite

Run all backend unit, regression, security, and FastAPI end-to-end tests:

```powershell
pytest tests -v
```

### Coverage Areas
- `tests/test_ingestion.py` & `tests/test_platform_engines.py`: CSV/Excel/Parquet/JSON/SQLite ingestion, delimiter/encoding/header detection, raw preservation.
- `tests/test_config.py`: Config validation and industry override merging.
- `tests/test_profiling.py`, `tests/test_advanced_profiling.py`, `tests/test_universal_profiler.py`: 7 statistical/structural profiling engines, JSON strictness, fault isolation.
- `tests/test_contracts.py`, `tests/test_schema.py`, `tests/test_constraints.py`, `tests/test_retail_contextual_and_schema.py`: Contract validation, mixed Excel string/int identifiers, RET001/RET002 contextual triage, rule exceptions & audit trail.
- `tests/test_drift.py`: Schema, missingness, and distribution drift checks.
- `tests/test_platform_engines.py`: Semantic classifier, consistency & reversible transforms, advanced stats, feature intelligence, anomalies, temporal intelligence, BI KPIs, diagnostics, ML feasibility/training/forecasting/explainability, LP optimization, Monte Carlo simulation, trust gates, AI SQL firewall, and PDF/HTML/JSON/CSV/XLSX reports.
- `tests/test_api_e2e.py`: Full REST API lifecycle, persistence, security rejection (unsafe extensions, SQL guardrails), and edge cases (all-null/constant columns).

## Frontend Build, Typecheck, and Route Test

```powershell
cd frontend-next
npm install
npm run typecheck
npm run build
npm run test:routes
```

- `npm run typecheck` runs `next typegen` and then `tsc --noEmit`.
- `npm run build` writes a static export to `frontend-next/out`.
- `npm run test:routes` checks that all 24 workspace routes exist and that no Vite-only environment access remains.

FastAPI serves `frontend-next/out` at `/` when the directory exists. The old `frontend/` app remains for rollback.

## Browser Verification

Start FastAPI on `127.0.0.1:8000` and the Next.js dev server on `127.0.0.1:3000`. Then check:

- Overview, Datasets, Explorer, Relationships, and Decision Studio.
- Dataset upload and demo switching.
- Explorer pagination, sorting, filtering, and column inspection.
- Contract save and rule exception registration.
- Transformation preview, apply, and rollback.
- Decision simulation and the tornado chart.
- AI Analyst question and SQL result table.
- Report downloads.
- Light and dark themes, Ctrl+K, and a 390 px viewport.

Phase 2 checked Overview, Datasets, Explorer, Relationships, and Decision Studio, plus the decision simulation, PDF export, AI query, theme toggle, command palette, and the 390 px layout. The remaining checks are listed in `docs/phase-2-report.md`.

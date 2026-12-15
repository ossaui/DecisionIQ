# DecisionIQ — Phase 2 Report

**Branch:** `migration/nextjs-connectors`
**Date:** 2026-12-15
**Scope:** Migrate the standalone React frontend to Next.js. Keep FastAPI and the Python engines unchanged. Prepare extension points for Grafana OSS and Apache Superset. Do not implement Phase 3.

---

## 1. Result

The Next.js frontend is in `frontend-next/`. It uses the App Router, strict TypeScript, the existing DecisionIQ Precision design tokens, and the existing FastAPI API.

The old `frontend/` app remains in the repository as a rollback path. The legacy `dashboard/` remains unchanged.

Phase 2 is complete for the frontend migration. Phase 3 work (full ECharts removal, connector implementation, auth, hardening) has not started.

---

## 2. What changed

### 2.1 New Next.js application

| Area | Change |
|---|---|
| Framework | Next.js 16.5.1 with the App Router and React 19.2 |
| Rendering | Static export (`output: 'export'`) served by FastAPI in single-server mode |
| Language | TypeScript with `strict: true` |
| Styling | Tailwind CSS 3.4 with the existing DecisionIQ Precision tokens |
| Routes | 24 workspace routes, one per existing `NavPage` |
| Shell | Ported `AppShell`, sidebar, header, dataset/version/industry selectors, context drawer, onboarding, toasts |
| Navigation | URL-based routing with `next/navigation`; the old `switch` router is gone |
| State | React Context plus TanStack Query; `localStorage` reads moved into effects to avoid hydration mismatch |
| API | Central typed client in `frontend-next/lib/api/client.ts`; all 48 endpoints are covered, including the 3 the old client did not wrap |
| Cancellation | The client accepts `AbortSignal`; the Overview queries pass TanStack's signal |
| Charts | Recharts for the Overview quality chart; ECharts retained temporarily for the other 14 charts |
| Connectors | `lib/connectors/` defines a shared analytical contract and Grafana/Superset adapters; no network calls |
| Errors | Route-level `error.tsx`, `loading.tsx`, and a not-found page |
| Accessibility | Skip link, focus styles, `aria-current`, `aria-expanded`, labelled controls, live toast region |
| Responsive | Sidebar collapses at `lg`; mobile menu and backdrop; no horizontal overflow at 390 px |

### 2.2 Backend changes

The Python engines, statistical methods, API paths, request bodies, and response bodies are unchanged.

Two small compatibility changes were made:

1. `src/decisioniq/api/main.py` now serves `frontend-next/out` first, then falls back to `frontend/dist`.
2. The default CORS origins now include `http://localhost:3000` and `http://127.0.0.1:3000` for the Next.js dev server.

### 2.3 Build and deployment

- `Dockerfile` builds `frontend-next` and copies the static export into the Python image.
- `.github/workflows/ci.yml` typechecks, builds, and route-tests `frontend-next`.
- `.env.example` includes the Next.js dev origin.
- `README.md`, `docs/ARCHITECTURE.md`, `docs/TESTING.md`, and `docs/DEPLOYMENT.md` are updated.

### 2.4 What did not change

- No statistical or decision algorithm was rewritten.
- No API path or payload shape changed.
- No database migration was added.
- No PostgreSQL service was added. The audit did not justify it for the current single-user prototype.
- No Power BI, Entra ID, Grafana Cloud, Grafana Enterprise, or paid LLM dependency was added.
- No Grafana or Superset service was started.

---

## 3. Test execution report

All commands below were executed on this machine on 2026-12-15.

| Check | Command | Result |
|---|---|---|
| Backend regression | `.venv/Scripts/python.exe -m pytest tests -q` | **202 passed, 2 warnings in 12.47s** |
| Next.js production build | `cd frontend-next && npm run build` | **Passed.** 27 static pages generated. Next.js 16.5.1. |
| Strict TypeScript | `cd frontend-next && npm run typecheck` | **Passed.** |
| Route manifest | `cd frontend-next && npm run test:routes` | **2 passed, 0 failed.** 24 routes found. No `import.meta.env` remains. |
| Backend health | `GET /api/v1/health` | **200** `{"status":"ok","service":"DecisionIQ","version":"2.0.0"}` |
| Frontend dev server | `GET http://127.0.0.1:3000/overview/` | **200** |
| Overview page | Browser snapshot | Rendered with the active dataset, KPI cards, Recharts quality chart, business KPIs, anomalies, and next actions. |
| Datasets page | Browser snapshot | Rendered upload area, demo launchers, 6 persisted datasets, semantic role table. |
| Explorer page | Browser snapshot | Rendered the visual profile and data-grid tabs. |
| Relationships page | Browser snapshot | Rendered 2 ECharts canvases: heatmap and network. |
| Decision Studio | Browser click on "Simulate What-If & Monte Carlo" | Returned a simulation result and rendered the tornado chart (1 canvas). |
| Report export | `POST /reports/export` with `format=pdf` | **200**, `application/pdf`, 39,711 bytes, `%PDF-` header. |
| AI Analyst | `POST /ai/query` | **200**, deterministic grounded answer, SQL citation, no LLM key. |
| Theme toggle | Browser click | Switched theme and persisted `diq_theme=light`. |
| Command palette | `Ctrl+K` | Opened the dialog and focused the search input. |
| Responsive layout | 390 × 844 viewport | No horizontal overflow (`scrollWidth 373 < 390`); mobile menu visible. |

### 3.1 What was not tested

- Browser upload of a new file. The backend end-to-end suite covers upload, preview, transform, drift, ML, decision, AI, and export.
- All 24 routes in a browser. Five routes were opened directly.
- Excel, Parquet, JSON, SQLite, and read-only SQL uploads through the new UI.
- All five report formats through the UI. PDF was tested through the API.
- Docker image build and Docker Compose startup.
- GitHub Actions execution.
- Grafana and Superset. They are not implemented.
- Pixel-level visual comparison with the old app.
- A side-by-side numerical diff between the old and new frontends. The backend is unchanged, so the numbers come from the same code. The 202-test suite is the regression guard.

---

## 4. Numerical consistency

The Python engines were not modified. The frontend calls the same `/api/v1` endpoints with the same request bodies.

Evidence:

- `pytest tests -q` passes 202 tests, including `tests/test_api_e2e.py` and `tests/test_platform_engines.py`.
- The live quality response for the active dataset is `overall_measured_quality_score: 100.0`, `quality_grade: "A"`, `measured_dimensions_count: 4`.
- The live decision simulation returned `P(Beat Baseline)=94.45%` and a Monte Carlo interval. The UI rendered the same values.

No numerical regression was observed. A formal old-vs-new numerical diff was not run.

---

## 5. Free and open-source compliance

| Requirement | Status |
|---|---|
| No mandatory software license, subscription, or API cost | Met. All runtime dependencies are free and open source. |
| No Power BI integration | Met. No Power BI code, SDK, tenant, or capacity. |
| No Entra ID integration for Power BI | Met. |
| No Power BI Embedded | Met. |
| No Grafana Cloud or Enterprise feature | Met. Only an optional Grafana OSS extension point exists. |
| No commercial Superset hosting dependency | Met. Only an optional Apache Superset extension point exists. |
| No mandatory paid cloud service | Met. |
| No mandatory paid LLM API | Met. The AI Analyst works in deterministic mode without a key. |
| No commercial library with a paid production license | Met. |
| CSV, JSON, and read-only SQL connectivity | Preserved in the backend. |
| No temporary free trials | Met. No trial service is used. |

The full inventory is in `docs/dependency-inventory.md`.

---

## 6. Unresolved issues and limitations

| # | Issue | Impact | Next step |
|---:|---|---|---|
| 1 | ECharts is still in `frontend-next` and `dashboard/` | Bundle size and two chart stacks remain. | Phase 3: replace the 14 charts and remove both ECharts bundles. |
| 2 | The legacy `dashboard/` is unchanged | It still embeds ECharts 5.6.1. | Phase 3 decision D3: rebuild or retire. |
| 3 | No authentication or authorization | The app is for trusted local use. | Decide D4 before any network exposure or connector. |
| 4 | No Python lock file | Builds are not fully reproducible. | D6: declare all runtime dependencies and add a lock file. |
| 5 | No browser end-to-end suite | Only a route manifest test exists. | Add Playwright or an equivalent smoke suite in Phase 3. |
| 6 | The old `frontend/` app remains | Two frontends exist during the rollback window. | Remove or archive after sign-off. |
| 7 | Docker and CI were not run locally | The Dockerfile and workflow are updated but unverified. | Run `docker compose build` and a CI dry run. |
| 8 | Next.js dev uses port 3000 | The backend CORS default and `.env.example` now include it. | Keep `.env` in sync on existing machines. |
| 9 | `next-env.d.ts` is generated | It is gitignored. `npm run typecheck` runs `next typegen` first. | Keep the script order. |
| 10 | ECharts loads on demand | The wrapper imports ECharts inside an effect. | Remove in Phase 3. |
| 11 | No PostgreSQL | SQLite is sufficient for the current single-user mode. | Revisit only if multi-user or multi-worker deployment is required. |
| 12 | No saved-view UI | The API client now wraps the endpoints, but no page uses them. | Add a saved-view control in Phase 3 if needed. |

---

## 7. Migration changelog

### Added

- `frontend-next/` Next.js 16 App Router application.
- 24 route files under `frontend-next/app/(workspace)/`.
- `frontend-next/lib/api/client.ts` typed API client with `AbortSignal` support.
- `frontend-next/providers/workspace.tsx` route-aware workspace provider.
- `frontend-next/lib/navigation.ts` centralized route and navigation map.
- `frontend-next/components/charts/QualityBarChart.tsx` Recharts chart.
- `frontend-next/lib/connectors/` Grafana and Superset extension points.
- `frontend-next/hooks/use-api-query.ts` cancellation-aware query hook.
- `frontend-next/tests/routes.test.mjs` route manifest test.
- `docs/phase-2-report.md` and `docs/dependency-inventory.md`.

### Changed

- `src/decisioniq/api/main.py`: static mount prefers `frontend-next/out`; CORS default includes port 3000.
- `Dockerfile`: builds the Next.js static export.
- `.github/workflows/ci.yml`: typechecks, builds, and route-tests `frontend-next`.
- `.env.example`: adds the Next.js dev origin.
- `README.md`, `docs/ARCHITECTURE.md`, `docs/TESTING.md`, `docs/DEPLOYMENT.md`, and the Phase 1 audit documents.

### Not changed

- Python analytical engines.
- API paths and payloads.
- SQLite and Parquet storage.
- The legacy `frontend/` and `dashboard/` code.

---

## 8. Phase 3 readiness

Phase 3 can start when the owner accepts this report.

### Ready

- The Next.js route structure is in place.
- The API client is centralized and typed.
- The workspace state and shell are ported.
- Recharts is installed and one native chart is live.
- The connector contract and adapter interface exist.
- The backend regression suite is green.

### Required before Phase 3 completes

1. Replace the 14 ECharts charts with Recharts or custom SVG.
2. Remove `echarts` from `frontend-next/package.json` and the lock file.
3. Decide D3 for `dashboard/assets/echarts.min.js`.
4. Add a browser smoke suite for the 24 routes and the highest-risk workflows.
5. Add authentication if the app will be exposed beyond localhost.
6. Add a Python lock file and declare all runtime dependencies.
7. Run the Docker build and the CI workflow.
8. Implement one connector only after D4 and D5 are closed. Start with Superset because it is Apache-2.0 and self-hosted.

### Recommended Phase 3 order

1. Chart replacement and ECharts removal.
2. Browser smoke suite and visual checks.
3. Legacy dashboard decision.
4. Python dependency lock and Docker verification.
5. Superset extension point, then Grafana OSS if needed.
6. Authentication and hardening.

---

## 9. Sign-off

| Area | Result | Evidence |
|---|---|---|
| Backend regression | Pass | 202 tests |
| Next.js build | Pass | 27 static pages |
| Strict TypeScript | Pass | `tsc --noEmit` |
| Route manifest | Pass | 24 routes |
| Live API compatibility | Pass | health, quality, decision, report, AI |
| Responsive layout | Pass | 390 px, no overflow |
| Free/open-source compliance | Pass | dependency inventory |
| Full visual parity | Not verified | 5 of 24 routes opened |
| Full workflow parity | Partially verified | decision and report tested; upload not tested in the browser |

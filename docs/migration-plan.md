# DecisionIQ — Migration Plan

**Status:** Plan only. No migration code has been written.
**Branch:** `migration/nextjs-connectors`.
**Source branch:** `feat/decisioniq-platform` at `6ab15934`.
**Related documents:** `docs/architecture-audit.md`, `docs/feature-parity-checklist.md`, `docs/connector-feasibility.md`.

> This plan assumes the audit findings are correct. If a finding changes, update the plan before starting the phase that depends on it.

---

## 1. Objectives

1. Move the React frontend to Next.js with TypeScript.
2. Remove Apache ECharts from the repository.
3. Add enterprise analytics connectors for Microsoft Power BI, Grafana, and Apache Superset.
4. Keep the FastAPI backend and all working statistical and decision engines unchanged.

## 2. Non-Goals

- No rewrite of the analytical engines.
- No change to the statistical methods or report formats.
- No multi-tenant SaaS build in this migration.
- No connector implementation in this phase. Connectors are a separate program after the frontend cutover.
- No visual redesign. The "DecisionIQ Precision" look must be preserved.

---

## 3. Guiding Constraints

| Constraint | Reason |
|---|---|
| The API contract at `/api/v1` must not change during the frontend migration. | The backend is tested and working. Changing both sides at once hides regressions. |
| The old Vite app stays runnable until parity is signed off. | It is the rollback path. |
| No ECharts import may remain in `frontend/` or `dashboard/` at cutover. | The requirement is complete removal, not partial removal. |
| Every migrated page must have a route and a smoke check. | The current app has no URL routing, so route parity is new work. |
| The backend test suite must stay at 202 passing tests or better. | It is the only automated safety net today. |
| Do not combine the framework move with a Tailwind or React major upgrade. | It makes failures hard to attribute. |

---

## 4. Decisions Required Before Phase 1

These decisions are not made by this plan. They need an owner and a date.

| ID | Decision | Options | Recommendation | Why it matters |
|---|---|---|---|---|
| D1 | Next.js rendering mode | (a) Static export (`output: 'export'`) served by FastAPI. (b) Next.js Node server with `/api` proxy. (c) Hybrid. | **(a) Static export** for the first cutover. It preserves the current single-server deployment and avoids a second runtime. Revisit if server features are needed later. | Changes Docker, CI, and the FastAPI static mount. |
| D2 | Chart replacement library | (a) Nivo. (b) Recharts + custom SVG for heatmap/network. (c) visx. (d) Chart.js + custom heatmap/network. | **Spike (a) and (b) for one week.** Nivo covers bar, line, scatter, heatmap, and network in one MIT-licensed family. Recharts is smaller for standard charts but needs custom work for heatmap and force graph. | Determines bundle size, API, and the chart rewrite effort. |
| D3 | Legacy dashboard fate | (a) Rebuild with the new chart library. (b) Retire it and point users to the React app. (c) Keep it as an archived artifact outside the build. | **(b) Retire** if no user depends on it. It duplicates the React app and is generated from reports. Confirm with the owner. | "Completely remove ECharts" includes `dashboard/assets/echarts.min.js`. |
| D4 | Authentication scope | (a) None, keep trusted local mode. (b) Add a minimal auth layer. (c) Full multi-tenant auth. | **(a) for the frontend migration; (b) before any connector is exposed beyond localhost.** | Connectors cannot enforce per-user access without identity. |
| D5 | Connector direction | (a) Publish DecisionIQ data to the BI tool. (b) Embed BI dashboards in DecisionIQ. (c) Both. | **Decide per vendor.** See `docs/connector-feasibility.md`. | Changes the API, auth, and infrastructure work. |
| D6 | Python dependency lock | (a) Keep ad hoc installs. (b) Add a lock file and declare all runtime deps in `pyproject.toml`. | **(b)** before connector work. | Reproducible builds and supply-chain review. |

**Gate:** Do not start Phase 1 until D1 and D2 have an owner and a written decision.

---

## 5. Target Architecture

### 5.1 Runtime

```
Browser
  └── Next.js app (static export or Node server)
        └── /api/v1/*  ──►  FastAPI (unchanged)
                              ├── SQLite metadata
                              ├── Parquet snapshots
                              └── analytical engines
```

### 5.2 Frontend structure

```
frontend-next/
  app/
    layout.tsx                 # root layout, fonts, theme bootstrap
    page.tsx                   # redirect to /overview
    (workspace)/
      layout.tsx               # AppShell: sidebar, header, context drawer
      overview/page.tsx
      projects/page.tsx
      datasets/page.tsx
      explorer/page.tsx
      quality/page.tsx
      contracts/page.tsx
      consistency/page.tsx
      anomalies/page.tsx
      drift/page.tsx
      statistics/page.tsx
      missing/page.tsx
      relationships/page.tsx
      temporal/page.tsx
      business/page.tsx
      diagnostics/page.tsx
      ml-studio/page.tsx
      forecasting/page.tsx
      explainability/page.tsx
      decision-studio/page.tsx
      decision-trust/page.tsx
      ai-analyst/page.tsx
      reports/page.tsx
      benchmark/page.tsx
      docs/page.tsx
  components/
    charts/                    # replacement chart components
    ...
  lib/
    api.ts                     # same contract as frontend/src/services/api.ts
    types.ts
  providers/
    workspace-provider.tsx     # client component
    query-provider.tsx         # client component
```

The exact folder names can change. The important part is one route per `NavPage` and a shared workspace layout.

### 5.3 Route map

| Current `NavPage` | Target route |
|---|---|
| `overview` | `/overview` |
| `projects` | `/projects` |
| `datasets` | `/datasets` |
| `explorer` | `/explorer` |
| `quality` | `/quality` |
| `contracts` | `/contracts` |
| `consistency` | `/consistency` |
| `anomalies` | `/anomalies` |
| `drift` | `/drift` |
| `statistics` | `/statistics` |
| `missing` | `/missing` |
| `relationships` | `/relationships` |
| `temporal` | `/temporal` |
| `business` | `/business` |
| `diagnostics` | `/diagnostics` |
| `ml_studio` | `/ml-studio` |
| `forecasting` | `/forecasting` |
| `explainability` | `/explainability` |
| `decision_studio` | `/decision-studio` |
| `decision_trust` | `/decision-trust` |
| `ai_analyst` | `/ai-analyst` |
| `reports` | `/reports` |
| `benchmark` | `/benchmark` |
| `docs` | `/docs` |

Add redirects from `/` to `/overview`. Keep the old page IDs in a compatibility map for the command palette and any saved state.

---

## 6. Phase Plan

### Phase 0 — Baseline and freeze (complete)

**Status:** Complete for this audit.

Tasks:

- [x] Record the current commit (`6ab15934`).
- [x] Run the backend test suite (202 passed).
- [x] Run the frontend production build (passes, 1,421.44 kB JS).
- [x] Inventory ECharts usage in both surfaces.
- [x] Inventory API endpoints and frontend calls.
- [x] Document state, auth, and storage.
- [x] Create the migration branch.

Exit criteria:

- Baseline numbers are recorded.
- The audit documents exist.
- No application code has changed.

### Phase 1 — Decisions and scaffold (1 week)

Tasks:

- [ ] Close D1 and D2.
- [ ] Create `frontend-next/` alongside `frontend/`. Do not delete `frontend/`.
- [ ] Scaffold Next.js with TypeScript, App Router, Tailwind 3, and the existing token set.
- [ ] Copy `tailwind.config.js` tokens and `index.css` component classes.
- [ ] Add `QueryClientProvider` and a client-only `WorkspaceProvider`.
- [ ] Add a typed API client that mirrors `frontend/src/services/api.ts`.
- [ ] Add a route smoke test that visits every route and asserts a heading.
- [ ] Add a bundle-size budget check.

Exit criteria:

- `frontend-next` builds.
- Every route renders a placeholder with the shared shell.
- The API client compiles against the current types.
- No ECharts dependency in `frontend-next`.

### Phase 2 — Shell and state parity (1 week)

Tasks:

- [ ] Port `AppShell`: header, sidebar, dataset selector, version selector, industry selector, theme toggle, context drawer, onboarding modal, toasts.
- [ ] Port `CommandPalette` and Ctrl+K.
- [ ] Port `WorkspaceProvider` with `localStorage` reads in `useEffect` to avoid hydration mismatch.
- [ ] Persist `diq_page`, `diq_dataset_id`, `diq_theme`, `diq_onboarded` with the same keys.
- [ ] Add route-aware navigation: clicking a nav item changes the URL.
- [ ] Keep the old page IDs in a map for saved state.

Exit criteria:

- The shell looks and behaves like the current app.
- Reloading a route keeps the active dataset.
- Theme and onboarding persist.
- No hydration warnings in the browser console.

### Phase 3 — Data and trust pages (2 weeks)

Pages: `datasets`, `explorer`, `quality`, `contracts`, `consistency`, `anomalies`, `drift`.

Tasks:

- [ ] Port each page as a client component.
- [ ] Reuse the existing API client methods.
- [ ] Port the TanStack Table grid in Explorer.
- [ ] Port the contract editor and exception registration.
- [ ] Port the transformation preview/apply/rollback flow.
- [ ] Add route-level smoke checks and one interaction check per page.

Exit criteria:

- All seven routes pass the smoke checks.
- Upload, demo load, semantic overrides, contract save, transform apply, and rollback work against the unchanged backend.
- No console errors.

### Phase 4 — Analytics and predictive pages (2 weeks)

Pages: `statistics`, `missing`, `relationships`, `temporal`, `business`, `diagnostics`, `ml-studio`, `forecasting`, `explainability`.

Tasks:

- [ ] Port each page.
- [ ] Replace ECharts with the chosen chart components.
- [ ] Reproduce the correlation heatmap click-to-inspect behavior.
- [ ] Reproduce the force-directed network.
- [ ] Reproduce the forecast interval chart.
- [ ] Reproduce the ROC and actual-vs-predicted charts.
- [ ] Add chart-level visual checks.

Exit criteria:

- All nine routes pass.
- Every chart renders with the same data shape.
- The heatmap click opens the context drawer with the same evidence text.
- No ECharts import remains in these pages.

### Phase 5 — Decision and resource pages (1 week)

Pages: `overview`, `decision-studio`, `decision-trust`, `ai-analyst`, `reports`, `benchmark`, `docs`, `projects`.

Tasks:

- [ ] Port each page.
- [ ] Replace the quality bar chart, tornado chart, and LP allocation chart.
- [ ] Port report preview and downloads.
- [ ] Port the AI Analyst SQL result table.
- [ ] Port the benchmark cards.

Exit criteria:

- All eight routes pass.
- Report downloads work for all five formats.
- Decision simulation and optimization charts render.

### Phase 6 — Cutover (1 week)

Tasks:

- [ ] Remove the ECharts dependency from `frontend/package.json` and the lock file.
- [ ] Delete `frontend/src/components/EChartBox.tsx`.
- [ ] Remove the unused `EChartBox` import from `DataTrustPages.tsx` (or delete the old app after cutover).
- [ ] Decide and execute D3 for the legacy dashboard.
- [ ] Update `README.md`, `docs/ARCHITECTURE.md`, and `docs/TESTING.md` to remove ECharts references.
- [ ] Update the Dockerfile for the Next.js output.
- [ ] Update CI to build the Next.js app.
- [ ] Update the FastAPI static mount if the output directory changes.
- [ ] Keep the old `frontend/` for one release as a rollback artifact, or archive it on a branch.

Exit criteria:

- `grep -ri echarts` returns no application references (documentation may mention the removal history).
- The production build passes.
- The Docker image builds.
- The app runs in single-server mode.
- The backend tests still pass.

### Phase 7 — Connectors (separate program, 4–8 weeks)

This phase starts only after the frontend cutover is stable.

Tasks:

- [ ] Close D4 and D5.
- [ ] Add a `src/decisioniq/connectors/` package with a common interface.
- [ ] Add a secrets strategy.
- [ ] Add an outbound HTTP client with retries and timeouts.
- [ ] Add a stable read model or export contract.
- [ ] Implement one connector first (recommended: Superset, because it is Apache 2.0 and self-hosted).
- [ ] Add connector tests with recorded fixtures.
- [ ] Add operational documentation.

Exit criteria:

- One connector works end to end in a staging environment.
- Credentials are not committed.
- The connector has a health check and a failure mode.
- Licensing review is complete.

### Phase 8 — Hardening (ongoing)

- [ ] Add API contract tests generated from OpenAPI.
- [ ] Add auth if D4 requires it.
- [ ] Add rate limiting and request size limits.
- [ ] Add security headers.
- [ ] Add a Python lock file.
- [ ] Add a non-root Docker user.
- [ ] Add performance budgets for the frontend.
- [ ] Add a retention policy for artifacts and Parquet versions.

---

## 7. Work Breakdown and Indicative Effort

These are indicative ranges for one senior full-stack engineer. They are not commitments.

| Workstream | Effort |
|---|---:|
| Phase 1: decisions and scaffold | 1 week |
| Phase 2: shell and state | 1 week |
| Phase 3: data and trust pages | 2 weeks |
| Phase 4: analytics and predictive pages | 2 weeks |
| Phase 5: decision and resource pages | 1 week |
| Phase 6: cutover | 1 week |
| Chart replacement spike | 1 week (inside Phase 1) |
| Connectors (one vendor) | 2–4 weeks |
| Connectors (all three) | 6–10 weeks |
| Hardening | 2–4 weeks |

**Total frontend migration:** about 8 weeks.
**Total with all connectors:** about 16–22 weeks.

The connector estimate is uncertain because it depends on D4 and D5, vendor access, and licensing.

---

## 8. Test Strategy

### 8.1 Backend

- Keep `pytest tests -q` green. Target: 202 passed or more.
- Add contract tests that assert the response shape of the 48 endpoints. Use the existing `TestClient` fixture in `tests/test_api_e2e.py` as a starting point.
- Add a security test for the AI SQL firewall that covers DuckDB table functions and quoted paths. This is a gap in the current suite.
- Do not change engine behavior during the frontend migration.

### 8.2 Frontend

- Route smoke test: visit all 24 routes, assert the page heading and no error boundary.
- Interaction checks for the highest-risk flows:
  - Upload a CSV and see the dataset in the list.
  - Switch dataset and version.
  - Preview, apply, and roll back a transformation.
  - Save a contract and register an exception.
  - Run a decision simulation and see the tornado chart.
  - Download a PDF report.
- Chart checks: assert each chart container renders and has a non-zero size. Visual snapshots are optional but recommended for the heatmap and network.
- Hydration check: no hydration warnings in the browser console.
- Bundle budget: set a limit based on the post-migration measurement. Do not claim a reduction before measuring.

### 8.3 Manual acceptance

- Compare the old and new app side by side for each page.
- Use the same dataset (for example the manufacturing demo) for both.
- Check light and dark themes.
- Check a narrow viewport and a wide viewport.
- Check the command palette and keyboard shortcut.
- Check that the context drawer opens from the heatmap.

---

## 9. Acceptance Gates

| Gate | Criteria | Blocks |
|---|---|---|
| G0 — Baseline | 202 tests pass; frontend build passes; audit docs merged. | Phase 1 |
| G1 — Decisions | D1 and D2 recorded with an owner. | Phase 1 |
| G2 — Scaffold | Next.js app builds; all routes render placeholders; no ECharts. | Phase 2 |
| G3 — Shell parity | Navigation, dataset/version/industry selectors, theme, onboarding, command palette work. | Phase 3 |
| G4 — Data parity | All data and trust pages work against the unchanged API. | Phase 4 |
| G5 — Analytics parity | All analytics and predictive pages work; charts match. | Phase 5 |
| G6 — Full parity | All 24 routes pass; feature checklist is complete. | Phase 6 |
| G7 — Cutover | ECharts removed; Docker builds; single-server mode works; docs updated. | Release |
| G8 — Connector readiness | Auth, secrets, and read model decided. | Phase 7 |

---

## 10. Rollback Plan

1. Keep `frontend/` in the repository until G7 is signed off.
2. Keep the Vite build in CI until G7.
3. Tag the last known-good commit before cutover.
4. If the Next.js app fails in production, redeploy the previous image. The backend is unchanged, so data and API behavior are unaffected.
5. If a single page fails, keep the old app available on a separate port or path until the page is fixed.
6. Do not delete the legacy dashboard until D3 is confirmed and a backup exists.

---

## 11. Risks and Mitigations

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Hydration mismatch from `localStorage` | High | Medium | Read storage in `useEffect`; render a stable shell first. |
| Chart parity gaps (heatmap, network) | Medium | High | Spike the replacement early; build the heatmap and network first. |
| Route behavior differs from the `switch` | Medium | Medium | Write a route map and a smoke test before porting pages. |
| Static export limits future features | Medium | Medium | Decide D1 explicitly; document the trade-off. |
| Bundle size grows | Medium | Medium | Measure after each phase; set a budget. |
| Backend regression from accidental edits | Low | High | Do not edit backend code; run the suite on every PR. |
| Connector licensing surprise | Medium | High | Legal review before implementation; start with Superset. |
| Auth added late | High | High | Decide D4 before connectors; do not expose connectors without it. |
| Python dependency drift | High | Medium | Add a lock file before connector work. |
| Legacy dashboard forgotten | Medium | Medium | Make D3 a gate in Phase 6. |

---

## 12. Definition of Done

The migration is done when:

- [ ] The Next.js app serves all 24 routes.
- [ ] The feature parity checklist is complete.
- [ ] Apache ECharts is absent from `frontend/` and `dashboard/`.
- [ ] The backend test suite passes.
- [ ] The frontend build passes with a recorded bundle size.
- [ ] The Docker image builds and runs.
- [ ] Single-server mode works at `http://127.0.0.1:8000/`.
- [ ] The README and architecture docs describe the new stack.
- [ ] The old Vite app is archived or removed with a rollback note.
- [ ] Connector decisions are recorded, even if connector implementation is deferred.

---

## 13. Open Questions

1. Does the legacy `dashboard/` have active users, or is it a build artifact?
2. Is the target deployment still a single container, or will the frontend run separately?
3. Is there an identity provider available for D4?
4. Which connector is the business priority?
5. Is there a budget for Power BI capacity?
6. Who owns the legal review for Grafana's AGPLv3?
7. Is there a target date or release train?

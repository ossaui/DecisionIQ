# DecisionIQ — Free and Open-Source Dependency Inventory

**Date:** 2026-12-16
**Scope:** Phase 3 Next.js frontend (Recharts, native SVG/HTML visualizations) and the FastAPI backend.
**Rule:** No mandatory license, subscription, or API cost. No paid production library.

> License names are the ones declared by each project. Check the upstream license file before redistribution. This inventory is not legal advice.

---

## 1. Frontend (`frontend-next`)

| Package | Version | License | Purpose | Paid requirement |
|---|---:|---|---|---|
| `next` | 16.5.1 | MIT | App Router, static export, build | None |
| `react` | 19.2.0 | MIT | UI runtime | None |
| `react-dom` | 19.2.0 | MIT | DOM renderer | None |
| `@tanstack/react-query` | 5.108.7 | MIT | Server state and caching | None |
| `@tanstack/react-table` | 8.21.3 | MIT | Explorer data grid | None |
| `recharts` | 3.11.3 | MIT | Conventional charts: histogram, temporal, forecast, ROC, scatter, grouped allocation bars | None |
| `tailwindcss` | 3.4.16 | MIT | Styling and custom visualization CSS variables | None |
| `postcss` | 8.4.49 | MIT | CSS pipeline | None |
| `autoprefixer` | 10.4.20 | MIT | CSS prefixes | None |

### Frontend development and test packages

| Package | Version | License | Purpose | Paid requirement |
|---|---:|---|---|---|
| `typescript` | 5.6.2 | Apache-2.0 | Type checking | None |
| `@types/node` | 22.x | MIT | Node types | None |
| `@types/react` | 19.x | MIT | React types | None |
| `@types/react-dom` | 19.x | MIT | React DOM types | None |
| `eslint` | 10.17.0 | MIT | Linting | None |
| `@eslint/js` | 10.0.1 | MIT | ESLint recommended rules | None |
| `typescript-eslint` | 8.76.0 | MIT | TypeScript ESLint rules | None |
| `eslint-plugin-react-hooks` | 7.1.1 | MIT | React Hooks rules | None |
| `globals` | 17.15.0 | MIT | Global variable definitions | None |
| `vitest` | 5.1.2 | MIT | Unit and component test runner | None |
| `jsdom` | 31.3.0 | MIT | Browser-like test environment | None |
| `@testing-library/react` | 16.3.3 | MIT | Component interaction tests | None |
| `@testing-library/jest-dom` | 8.0.0 | MIT | DOM matchers | None |
| `@testing-library/user-event` | 14.6.15 | MIT | User interaction simulation | None |

**Removed in Phase 3:** `echarts` 5.6.0 (and its dependencies) was uninstalled from `frontend-next`. The legacy Vite app (`frontend/`), `lucide-react`, the legacy `dashboard/`, and the bundled ECharts 5.6.1 file were removed with the retired folders.

**Native visualizations:** horizontal bars, correlation heatmap, box plot, relationship network, sensitivity tornado, and similar charts use browser SVG/HTML/CSS with no chart library. Recharts is used only for conventional cartesian charts.

---

## 2. Backend (existing)

| Package | License | Purpose | Paid requirement |
|---|---|---|---|
| `fastapi` | MIT | HTTP API | None |
| `uvicorn` | BSD-3-Clause | ASGI server | None |
| `python-multipart` | Apache-2.0 | Multipart uploads | None |
| `sqlalchemy` | MIT | SQLite metadata store | None |
| `pandas` | BSD-3-Clause | Data frames | None |
| `numpy` | BSD-3-Clause | Numerical arrays | None |
| `duckdb` | MIT | Read-only analytical SQL | None |
| `pyarrow` | Apache-2.0 | Parquet | None |
| `scikit-learn` | BSD-3-Clause | ML pipelines | None |
| `xgboost` | Apache-2.0 | Gradient boosting | None |
| `scipy` | BSD-3-Clause | Statistical tests | None |
| `statsmodels` | BSD-3-Clause | Time series and statistics | None |
| `matplotlib` | PSF-based Matplotlib license | PDF charts | None |
| `openpyxl` | MIT | Excel ingestion | None |
| `pandera` | MIT | Data contracts | None |
| `pyyaml` | MIT | Configuration | None |
| `psutil` | BSD-3-Clause | Memory metrics | None |
| `httpx` | BSD-3-Clause | Optional outbound HTTP | None |
| `chardet` | LGPL-2.1 | Encoding detection | None. LGPL compliance applies if redistributed. |
| `python-dotenv` | BSD-3-Clause | `.env` loading | None |

**Note:** `pyproject.toml` does not declare all of these. `requirements.txt` is not a reproducible lock file. This is unresolved issue D6.

---

## 3. Optional BI services (not installed)

| Service | Edition | License | Paid requirement | Phase 2 status |
|---|---|---|---|---|
| Grafana | OSS | AGPL-3.0 | None for the OSS edition | Readiness only; no connector deployed |
| Apache Superset | Apache Superset | Apache-2.0 | None | Readiness only; no connector deployed |
| PostgreSQL | Community | PostgreSQL License | None | Not used. SQLite is sufficient for the current mode. |

**Excluded:** Power BI Service, Power BI Embedded, Microsoft Entra ID for Power BI, Grafana Cloud, Grafana Enterprise, commercial Superset hosting, and any paid LLM API.

---

## 4. Fonts and icons

| Resource | License | Delivery | Paid requirement |
|---|---|---|---|
| Instrument Sans | SIL Open Font License 1.1 | Google Fonts | None |
| Plus Jakarta Sans | SIL Open Font License 1.1 | Google Fonts | None |
| Red Hat Mono | SIL Open Font License 1.1 | Google Fonts | None |
| Material Symbols | Apache-2.0 | Google Fonts | None |

The app loads these from Google Fonts at runtime, as the old app did. No font file is bundled.

---

## 5. Runtime services

| Service | Required? | Cost | Notes |
|---|---|---|---|
| FastAPI process | Yes | None | Local Python process |
| SQLite | Yes | None | Local file |
| Parquet files | Yes | None | Local files |
| Grafana OSS | No | None | Optional Phase 3 |
| Apache Superset | No | None | Optional Phase 3 |
| LLM API | No | Optional | Core AI Analyst works without a key |

---

## 6. Compliance checks

- [x] No Power BI SDK or service.
- [x] No Entra ID app registration.
- [x] No Grafana Cloud or Enterprise feature.
- [x] No commercial Superset hosting.
- [x] No paid LLM requirement.
- [x] No trial-only service.
- [x] All installed packages are free and open source.
- [ ] Python dependency lock file (D6).
- [ ] Final license review before redistribution.

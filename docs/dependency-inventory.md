# DecisionIQ — Free and Open-Source Dependency Inventory

**Date:** 2026-12-15
**Scope:** Phase 2 Next.js frontend and the existing FastAPI backend.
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
| `recharts` | 3.11.3 | MIT | Native charts (Phase 2 quality chart) | None |
| `echarts` | 5.6.0 | Apache-2.0 | Temporary chart compatibility | None. Remove in Phase 3. |
| `tailwindcss` | 3.4.16 | MIT | Styling | None |
| `postcss` | 8.4.49 | MIT | CSS pipeline | None |
| `autoprefixer` | 10.4.20 | MIT | CSS prefixes | None |
| `typescript` | 5.6.2 | Apache-2.0 | Type checking | None |
| `@types/node` | 22.x | MIT | Node types | None |
| `@types/react` | 19.x | MIT | React types | None |
| `@types/react-dom` | 19.x | MIT | React DOM types | None |

**Removed from the old frontend:** `lucide-react` was not carried over. The app uses Material Symbols from Google Fonts, as before.

**Temporary:** ECharts is Apache-2.0 and free, but it is not the target stack. Phase 3 removes it.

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
| Grafana | OSS | AGPL-3.0 | None for the OSS edition | Extension point only |
| Apache Superset | Apache Superset | Apache-2.0 | None | Extension point only |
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

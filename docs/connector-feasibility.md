# DecisionIQ — Connector Feasibility

**Scope (Phase 2 revision):** Grafana OSS and Apache Superset only. Microsoft Power BI is removed from the implementation scope.
**Status:** Feasibility assessment only. No connector integration exists in the repository. Phase 2 added extension points in `frontend-next/lib/connectors/`.
**Related documents:** `docs/architecture-audit.md`, `docs/migration-plan.md`, `docs/feature-parity-checklist.md`, `docs/phase-2-report.md`.

> **Phase 2 scope change:** Power BI Service, Power BI Embedded, and Microsoft Entra ID for Power BI are out of scope. The Power BI analysis below is kept as historical reference. Do not use it as an implementation plan. The approved targets are Grafana OSS (AGPL-3.0) and Apache Superset (Apache-2.0). Both are optional. Neither may require a paid service.

> The repository contains no connector package, no vendor SDK, no OAuth flow, and no outbound integration client. The only outbound HTTP call is the optional LLM polish in `src/decisioniq/ai/analyst.py`. Every conclusion below is about new work.

---

## 1. Executive Summary

| Vendor | License | Hosting | Main auth | Embedding requirement | Additional infrastructure | Indicative effort | Recommendation |
|---|---|---|---|---|---|---|---|
| Microsoft Power BI | Commercial | Microsoft cloud | Microsoft Entra ID (service principal or master user) | Capacity (A/EM/P/F SKU) for embedded analytics; Pro/PPU to publish | Azure tenant, app registration, capacity, workspace | 3–5 weeks | **Out of scope.** Removed in Phase 2. |
| Grafana | AGPLv3 (core) | Self-hosted or Grafana Cloud | Service accounts; JWT or reverse proxy for iframe identity | `allow_embedding=true`; not available in Grafana Cloud for panel embedding | Grafana server, data source, reverse proxy | 2–3 weeks | Second. Good for operational metrics. |
| Apache Superset | Apache 2.0 | Self-hosted | Service account + guest token | `EMBEDDED_SUPERSET` flag, allowed origins, guest token | Superset server, metadata DB, Redis (optional), SQL data source | 3–4 weeks | First. Lowest licensing friction. |

**Main conclusion:** The connectors are feasible, but they are not a frontend feature. They need authentication, secrets management, a stable read model, network egress, and an operational owner. DecisionIQ has none of these today. Start with one vendor, not two. Power BI is removed from the implementation scope.

---

## 2. What DecisionIQ Can Offer a BI Tool

DecisionIQ has four data surfaces that a connector can use:

| Surface | What it is | Evidence | Suitability |
|---|---|---|---|
| REST JSON API | 48 endpoints under `/api/v1` | `src/decisioniq/api/main.py` | Good for pull-based connectors, but the payloads are engine-defined and not versioned. |
| SQLite metadata | Projects, datasets, versions, artifacts | `src/decisioniq/storage/store.py` | Easy to read, but not a production BI data source. |
| Parquet snapshots | One file per dataset version | `data/processed/{dataset_id}_{version_id}.parquet` | Good for batch export and columnar analytics. |
| Report exports | PDF, HTML, XLSX, CSV, JSON | `src/decisioniq/reporting/generator.py` | Good for scheduled distribution, not for interactive BI. |

**Gap:** There is no stable, documented "analytics read model" with named tables, columns, and versioning. The artifact payloads are JSON blobs whose shape is defined by the engines. A connector that reads them directly will break when an engine changes its output.

**Recommendation:** Define a read model before building any connector. It can be:

- A set of SQL views over a Postgres database, or
- A set of Parquet tables with a documented schema, or
- A versioned REST export endpoint with a JSON schema.

The read model is the contract. The connectors consume it. The engines stay unchanged.

---

## 3. Two Integration Modes

The request says "introduce enterprise analytics connectors." That can mean two different things. Decide per vendor.

### Mode A — Publish (DecisionIQ → BI tool)

DecisionIQ pushes datasets, metrics, and analytical outputs to the BI tool. Users explore them in the BI tool.

- Pros: Uses the BI tool's strength. No need to embed vendor UI in DecisionIQ.
- Cons: Data duplication. Sync scheduling. Schema mapping. Access control must be replicated in the BI tool.
- Typical path: Parquet/CSV export, REST push, or a database connection.

### Mode B — Embed (BI tool → DecisionIQ)

DecisionIQ embeds the BI tool's dashboards or panels inside its own UI.

- Pros: One place for the user. The BI tool keeps its own access control.
- Cons: Requires vendor embedding licenses, identity mapping, iframe security, and a second runtime. It also adds a vendor dependency to the DecisionIQ UI.
- Typical path: Power BI embed tokens, Grafana iframe with JWT, Superset embedded SDK with guest tokens.

### Mode C — Hybrid

Publish curated data to the BI tool, and embed selected dashboards back into DecisionIQ. This is the most work and the most operational surface.

**Recommendation:** Start with Mode A for one vendor. Mode B needs authentication in DecisionIQ, which does not exist today.

---

## 4. Microsoft Power BI

### 4.1 What it is

Power BI is Microsoft's commercial BI platform. It runs in the Microsoft cloud and uses Microsoft Entra ID for identity.

### 4.2 Integration options

| Option | Direction | What DecisionIQ needs |
|---|---|---|
| Push datasets via REST API | Publish | Entra ID app, service principal, Power BI workspace, REST client. |
| Power BI connects to a database | Publish | A supported database (SQL Server, Postgres, etc.) with the read model. |
| Power BI connects to files | Publish | A file share or blob storage with Parquet/CSV exports. |
| Embed reports in DecisionIQ | Embed | Capacity, embed tokens, frontend embed component. |

### 4.3 Authentication

- Microsoft Entra ID is the identity provider.
- Two models:
  - **Service principal** (app-only): recommended by Microsoft for app-owned data. Requires admin settings: "Embed content in apps" and "Allow service principals to use Power BI APIs".
  - **Master user**: a Power BI Pro or PPU user. Requires delegated permissions and consent.
- REST API calls need an Entra token. Embedding needs an embed token.
- Scopes are not required when using a service principal; permissions are managed in the Power BI admin portal.

### 4.4 Licensing and cost

- Embedded analytics requires a capacity: A, EM, P, or F SKU.
- Publishing content needs a Power BI Pro or PPU account, or a service principal using the REST API.
- **Embed for your customers** (app owns data): app users do not need a Power BI license.
- **Embed for your organization** (user owns data): each app user needs a Power BI license.
- Capacity is billed hourly while the resource is active, even with no usage. Pause the resource to stop billing.

**Implication:** Power BI is the only one of the three with a mandatory capacity cost for embedding. Budget approval is a prerequisite.

### 4.5 Infrastructure

- Azure subscription.
- Microsoft Entra tenant.
- App registration with a client secret or certificate.
- Power BI workspace.
- Capacity (A/EM/P/F).
- Network egress from DecisionIQ to Microsoft endpoints.
- Secret storage for the client secret or certificate.

### 4.6 Risks

- Capacity cost can be significant and is ongoing.
- Tenant admin consent is required.
- Service principals cannot use "My Workspace".
- The embedding model (customers vs organization) changes the license requirement.
- Data residency depends on the capacity region.

### 4.7 Recommendation

Defer Power BI until:

1. The business confirms a budget for capacity.
2. An Entra tenant and admin consent are available.
3. The read model is stable.

Start with Mode A (publish a curated dataset) before Mode B (embed).

---

## 5. Grafana

### 5.1 What it is

Grafana is an open-source observability and dashboard platform. The core is licensed under AGPLv3. It can run self-hosted or as Grafana Cloud.

### 5.2 Integration options

| Option | Direction | What DecisionIQ needs |
|---|---|---|
| Grafana queries a JSON API | Publish | A stable read API and a Grafana data source plugin (for example Infinity). |
| Grafana queries a SQL database | Publish | A supported database with the read model. |
| Embed Grafana panels in DecisionIQ | Embed | `allow_embedding=true`, an auth method, and iframe security. |

### 5.3 Authentication

- API automation uses **service accounts** (the replacement for API keys).
- Iframe embedding can use:
  - **JWT authentication**: Grafana accepts a JWT in an HTTP header. A reverse proxy rewrites requests to include it.
  - **Anonymous access**: only where the deployment allows it.
- Users must be signed in to Grafana to view an embedded panel unless anonymous access is enabled.

### 5.4 Licensing

- Grafana core is **AGPLv3**.
- Embedding an unmodified Grafana instance in an iframe is a common pattern, but the AGPL network-use clause and distribution terms need a legal review for the intended deployment.
- Do not modify Grafana and distribute it without complying with the AGPL.
- Grafana Enterprise and Grafana Cloud have separate commercial terms.

### 5.5 Embedding limitations

- `allow_embedding` must be enabled. It is disabled by default to prevent clickjacking.
- Panel embedding and anonymous access are **not available in Grafana Cloud**. They are supported in Grafana Enterprise and Grafana Open Source.
- For Grafana Cloud, use shared dashboards or a supported embedding arrangement.

### 5.6 Infrastructure

- A Grafana instance (self-hosted or Cloud).
- A data source plugin or database connection.
- A reverse proxy if JWT-based iframe auth is used.
- Network access from Grafana to the DecisionIQ read API or database.
- Secret storage for service account tokens and JWT keys.

### 5.7 Risks

- AGPLv3 obligations need legal review.
- Embedding is not available in Grafana Cloud for panels.
- JWT and reverse proxy configuration is easy to misconfigure.
- Grafana is designed for time-series and operational metrics, not for DecisionIQ's decision artifacts. The data model may not fit naturally.

### 5.8 Recommendation

Use Grafana for operational metrics (job health, ingestion throughput, pipeline latency) rather than for the full decision intelligence surface. That is a natural fit and a smaller scope. Start with Mode A.

---

## 6. Apache Superset

### 6.1 What it is

Apache Superset is an open-source BI and data exploration platform from the Apache Software Foundation. It is licensed under the Apache License 2.0.

### 6.2 Integration options

| Option | Direction | What DecisionIQ needs |
|---|---|---|
| Superset connects to a SQL database | Publish | A supported SQL database with the read model. |
| Superset embeds a dashboard in DecisionIQ | Embed | `@superset-ui/embedded-sdk`, guest tokens, feature flag, allowed origins. |
| Superset queries a REST API | Publish | A custom database engine spec or a sync job. Superset has no native REST data source. |

### 6.3 Authentication

- Embedded dashboards use a **guest token**.
- The host backend calls Superset's `POST /api/v1/security/guest_token/` with a service account. The guest token is passed to the frontend.
- Do not call the guest token endpoint from client-side code.
- The `EMBEDDED_SUPERSET` feature flag must be enabled.
- The embedding domain and allowed origins must be configured by an admin.

### 6.4 Licensing

- Apache License 2.0. No license fee.
- No copyleft obligation for the host application.
- This is the lowest licensing friction of the three.

### 6.5 Infrastructure

- A Superset web server.
- A metadata database (Postgres or MySQL are the common choices).
- A data source database with the DecisionIQ read model.
- Redis for caching and, if used, Celery workers.
- A reverse proxy.
- A service account for guest tokens.
- Network access from Superset to the data source.

**Important:** Superset needs a SQL data source. DecisionIQ uses SQLite and Parquet. SQLite can be used for a demo, but it is not a production BI data source. Plan for a Postgres read model or a sync job that loads Parquet into a supported database.

### 6.6 Risks

- The read model is the main work, not the Superset install.
- Guest token issuance must be server-side and authenticated.
- Allowed origins must be exact; a wrong origin breaks embedding.
- Superset has its own upgrade and security patching cadence.
- The operational footprint is larger than a single container.

### 6.7 Recommendation

Start with Superset. It has the lowest licensing friction, it is self-hosted, and it forces the team to build the read model that the other connectors also need. Use Mode A first (Superset reads a Postgres read model), then add Mode B (embedded dashboard) after authentication exists.

---

## 7. Cross-Cutting Requirements

These are required for any connector, regardless of vendor.

### 7.1 Authentication and authorization

DecisionIQ has no authentication. Connectors need:

- A service identity for the connector itself.
- A way to map a DecisionIQ user to a vendor user or guest.
- A way to restrict which datasets a user can see.

**Minimum viable path:** run connectors in a trusted single-user or service-to-service mode, with no per-user mapping. Document the limitation.

**Proper path:** add an auth layer (OIDC or similar) and a dataset-level authorization model. This is a separate project.

### 7.2 Secrets management

Today, configuration is environment variables in `.env` (gitignored) and `DECISIONIQ_LLM_API_KEY`. Connectors add:

- Power BI client secret or certificate.
- Grafana service account token and JWT signing key.
- Superset service account credentials and guest token signing secret.

**Recommendation:** Use a secrets manager or, at minimum, a restricted `.env` with file permissions and no shell history. Never commit secrets. Rotate them.

### 7.3 Read model

Define a stable schema for the data the connectors consume. Suggested tables:

- `dim_dataset` — dataset id, name, industry, project, version.
- `dim_version` — version id, dataset id, version number, row count, created at.
- `fact_quality_dimension` — dataset, version, dimension, score, measurement type.
- `fact_validation_issue` — dataset, version, rule id, severity, affected rows.
- `fact_anomaly` — dataset, version, row index, score, classification.
- `fact_kpi` — dataset, version, kpi id, value, unit, formula.
- `fact_decision_scenario` — dataset, version, scenario, baseline, proposed, probability.
- `fact_job` — job id, type, status, duration.

This is a proposal, not an existing schema. The engines already produce the data; the work is to normalize and persist it.

### 7.4 Network and egress

- Power BI: outbound HTTPS to Microsoft endpoints.
- Grafana Cloud: outbound HTTPS to Grafana.
- Self-hosted Grafana and Superset: inbound from the vendor to DecisionIQ, or outbound from DecisionIQ to the vendor database.
- Document firewall rules and data residency.

### 7.5 Observability

Each connector needs:

- A health check.
- A last-success timestamp.
- A failure count and last error.
- A retry policy with backoff.
- A log entry per sync or embed token request.

### 7.6 Testing

- Use recorded fixtures, not live vendor calls, in CI.
- Add contract tests for the read model.
- Add a manual staging check against a real vendor tenant.
- Do not put vendor credentials in CI.

---

## 8. Comparison Matrix

| Criterion | Power BI | Grafana | Superset |
|---|---|---|---|
| License | Commercial | AGPLv3 (core) | Apache 2.0 |
| Hosting | Microsoft cloud | Self-hosted or Cloud | Self-hosted |
| Identity | Microsoft Entra ID | Grafana users, JWT, service accounts | Superset users, guest tokens, service accounts |
| Embedding | Embed token + capacity | iframe + `allow_embedding` + auth | Embedded SDK + guest token |
| Embedding in Cloud | Yes, with capacity | Panel embedding not available in Cloud | Not applicable (self-hosted) |
| Data path | REST, database, files | JSON API, SQL | SQL |
| Mandatory paid capacity | Yes, for embedding | No, but Enterprise/Cloud have terms | No |
| Additional servers | No, but Azure capacity | Yes, if self-hosted | Yes, plus metadata DB and Redis |
| Legal review | Contract review | AGPL review | Minimal |
| Operational load | Low (SaaS) | Medium | High |
| Best first use | Executive reporting | Operational metrics | Self-hosted BI and exploration |
| Recommendation | Later | Second | First |

---

## 9. Recommended Sequence

### Step 1 — Read model and auth decision (2–3 weeks)

- Define the read model tables and a versioned schema.
- Choose the storage: Postgres is the safest choice for Superset and Grafana SQL.
- Decide D4 (auth scope) and D5 (publish vs embed).
- Add a secrets strategy.

### Step 2 — Superset publish (2–3 weeks)

- Stand up Superset with a metadata database.
- Load the read model into Postgres.
- Create datasets and a dashboard.
- Add a sync job and a health check.
- No embedding yet.

### Step 3 — Superset embed (1–2 weeks, after auth)

- Enable `EMBEDDED_SUPERSET`.
- Configure allowed origins.
- Add a server-side guest token endpoint.
- Add the embedded SDK to the Next.js app.
- Test with a real user and a restricted dataset.

### Step 4 — Grafana publish (1–2 weeks)

- Stand up Grafana.
- Connect it to the read model or a JSON API.
- Build an operational dashboard (jobs, ingestion, pipeline latency).
- Add a service account and a health check.

### Step 5 — Grafana embed (1–2 weeks, optional)

- Enable `allow_embedding`.
- Configure JWT auth and a reverse proxy.
- Add the iframe to the Next.js app.
- Legal review of AGPL obligations.

### Step 6 — Power BI (3–5 weeks, after budget approval)

- Create the Entra app and service principal.
- Enable the admin settings.
- Provision capacity.
- Publish a curated dataset.
- Add embedding only if the business case is approved.

**Do not build all three at once.** Each vendor adds a runtime, a credential, a failure mode, and an on-call surface.

---

## 10. Effort Estimate

Indicative ranges for one senior engineer with vendor access. They are not commitments.

| Work | Effort |
|---|---:|
| Read model design and implementation | 2–3 weeks |
| Auth and secrets foundation | 2–4 weeks |
| Superset publish | 2–3 weeks |
| Superset embed | 1–2 weeks |
| Grafana publish | 1–2 weeks |
| Grafana embed | 1–2 weeks |
| Power BI publish | 2–4 weeks |
| Power BI embed | 2–3 weeks |
| Observability and runbooks | 1–2 weeks |
| **Total, all three, publish + embed** | **14–25 weeks** |

The range is wide because vendor access, licensing, and auth decisions can block work.

---

## 11. Decision Log

| ID | Decision | Options | Owner | Status |
|---|---|---|---|---|
| C01 | Connector direction per vendor | Publish / Embed / Both | Product + Architecture | Open |
| C02 | Read model storage | Postgres / DuckDB / REST only | Architecture | Open |
| C03 | Auth provider | None / OIDC / Vendor-native | Security + Architecture | Open |
| C04 | Secrets management | Env vars / Vault / Cloud secret manager | Security | Open |
| C05 | First vendor | Superset / Grafana / Power BI | Product | Open |
| C06 | Power BI capacity budget | Approved / Not approved | Finance | Open |
| C07 | Grafana AGPL legal review | Approved / Not approved | Legal | Open |
| C08 | Superset hosting | Self-managed / Managed service | Operations | Open |

---

## 12. What Not To Do

- Do not embed vendor dashboards in DecisionIQ before authentication exists.
- Do not store vendor secrets in the repository or in chat.
- Do not build all three connectors at once.
- Do not assume Power BI is free. Capacity is billed hourly.
- Do not treat the current JSON artifact payloads as a stable schema.
- Do not expose the AI SQL endpoint to connector users without a security review.
- Do not claim a connector is "enterprise-ready" without auth, audit, and a runbook.

---

## 13. Sources

Vendor documentation used for the licensing and embedding facts:

- Microsoft Learn — Capacity and SKUs in Power BI embedded analytics: https://learn.microsoft.com/en-us/power-bi/developer/embedded/embedded-capacity
- Microsoft Learn — Embedded analytics access tokens: https://learn.microsoft.com/en-us/power-bi/developer/embedded/embed-tokens
- Microsoft Learn — Embed with service principal: https://learn.microsoft.com/en-us/power-bi/developer/embedded/embed-service-principal
- Microsoft Learn — Power BI embedded analytics overview: https://learn.microsoft.com/en-us/power-bi/developer/embedded/embedded-analytics-power-bi
- Microsoft Learn — Power BI REST APIs: https://learn.microsoft.com/en-us/rest/api/power-bi
- Grafana — Share dashboards and panels: https://grafana.com/docs/grafana/latest/visualizations/dashboards/share-dashboards-panels
- Grafana — Configure JWT authentication: https://grafana.com/docs/grafana/latest/setup-grafana/configure-access/configure-authentication/jwt
- Grafana — Service accounts: https://grafana.com/docs/grafana/latest/administration/service-accounts
- Grafana — How to embed Grafana dashboards into web applications: https://grafana.com/blog/how-to-embed-grafana-dashboards-into-web-applications
- Grafana — Relicensing to AGPLv3: https://grafana.com/blog/grafana-loki-tempo-relicensing-to-agplv3
- Apache Superset — Embedding: https://superset.apache.org/user-docs/6.1.0/using-superset/embedding
- Apache Superset — Embedded SDK README: https://github.com/apache/superset/blob/master/superset-embedded-sdk/README.md

Repository evidence:

- `src/decisioniq/api/main.py` — 48 routes, CORS, static mount.
- `src/decisioniq/storage/store.py` — SQLite and Parquet persistence.
- `src/decisioniq/ai/analyst.py` — optional outbound LLM call.
- `src/decisioniq/reporting/generator.py` — report formats.
- `docs/ARCHITECTURE.md` — single-user local mode statement.
- `frontend/src/services/api.ts` — 45 client calls.

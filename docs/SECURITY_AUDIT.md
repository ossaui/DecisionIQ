# DecisionIQ security review

Reviewed 25 December 2026 against master 5ef98c6. This is a defensive code review and staging test record. No production traffic, infrastructure changes, credential rotation, data migration or subscription actions were performed. Findings refer to this branch unless marked baseline. Severity describes the potential impact of an observed weakness. "Fixed" covers the specific code issue. It does not certify the deployment.

## Summary and scope

Priority was assigned to ingestion before authentication, cross-account separation, analytical resource exhaustion, provider and SQL boundaries, and active content in exports. The existing authentication and ownership architecture was retained. No confirmed cross-account read was observed in the regression suite. Commercial use with confidential data remains pending infrastructure verification, stronger workload isolation, privacy review and independent assurance.

## Trust boundaries

- The static Next.js client is untrusted. Amplify serves public content and a tab-scoped bearer token is sent to the API over HTTPS. The server authenticates sessions against SQLAlchemy and assigns the acting principal. Route guards precede dataset access. Personal workspaces include projects, versions, artifacts, reports and private jobs. Fixed demo workspaces are shared.
- The 53 API operations in api/main.py fall into health and packaged benchmarks (public), account creation and sign-in (public, throttled), account and logout (authenticated), project and dataset listings (filtered), personal mutations, packaged demo loading, dataset routes (shared dependency) and job access (owner-scoped or public demo). Route enumeration tests cover unauthorized dataset requests. Successful behavior for every parameter combination was not tested.
- Files enter temporary storage and format-specific parsers. Private raw bytes and analytical versions are retained in the configured database. PostgreSQL and SQLite have different operational controls. Background work and ML caches are process-local.
- Analytical SQL runs in a dedicated in-memory DuckDB connection. Only generated summaries and question text are offered to the optional external model. Returned text is untrusted. Exported files cross another boundary into browsers and spreadsheet readers.

Paths below use src/decisioniq/ for Python and frontend-next/ for client files. Categories follow the supplied guide.

| # | Category | Severity | Status | Evidence, impact and control |
|---|---|---|---|---|
|1|Broken access control|High|Already Protected|api/main.py 262–301, 495–538, 1174–1192. Existing shared dependency, user-scoped listings and job checks. Retain route enumeration tests.|
|2|IDOR / BOLA|High|Fixed|api/main.py 1022–1068. Dataset-only ML cache could serve stale explanations after switching versions. Require matching user and active version, cap cache. storage/store.py 422–471 checks version and artifact membership.|
|3|Exposed API keys|High|Unverified|ai/analyst.py 296–377 and lib/api/client.ts 36–50. Key comes from server environment. Current file and build scans have limited signatures. Verify provider inventory and history separately.|
|4|Price manipulation|—|Not Applicable|No payment routes. Pricing deferred.|
|5|Negative purchase quantities|—|Not Applicable|No cart or purchase quantities. Analytical simulations now have independent domain bounds in api/main.py 153–180.|
|6|Fake payment|—|Not Applicable|No payment acceptance. Deferred.|
|7|Coupon and reward abuse|—|Not Applicable|No rewards or coupon redemption. Deferred.|
|8|Privilege escalation|Medium|Fixed|api/main.py 884–896 previously persisted client-supplied approver text. Record the authenticated user instead. This corrects audit attribution. No administrative roles are exposed.|
|9|Authentication and OTP|Medium|Already Protected|api/auth.py 41–111. Explicit Argon2id, dummy verification, generic login failure, 12/email and 40/IP per five minutes. OTP absent. Registration conflict still signals an existing account. Add verified email and recovery before commercial onboarding.|
|10|Prompt injection|High|Fixed|ai/analyst.py 100–119, 296–377. Separate bounded JSON question/facts, untrusted-data instruction, no model tools, best-effort redaction, no redirects, response ceiling and deterministic fallback. Model output fidelity is not guaranteed.|
|11|XSS and active exports|High|Fixed|reporting/generator.py 24–30, 227–275 previously interpolated text into HTML and spreadsheet cells. Escape HTML and guard string cells. features/explorer/ExplorerPage.tsx 127–138 and lib/csv.ts quote headers and values. AnalystAnswer.tsx renders React text. EChartBox.tsx uses rich text.|
|12|Malicious uploads|High|Fixed|Baseline api/main.py 529–572 checked file size after parsing. api/guards.py 45–193 and api/main.py 538–605 now authenticate before parsing, bound streams and validate file types, shape, memory and workbook expansion. ingestion/universal_loader.py 257–270, 467–486 limits untrusted SQLite to ordinary read-only tables. Parser isolation is pending.|
|13|Environment exposure|High|Pending|.gitignore excludes environment files. Dockerfile and render.yaml use server configuration. Remove secrets from build contexts and verify provider logs, repository history and deployment variables before release.|
|14|SQL / NoSQL injection|High|Fixed|ai/query_policy.py 1–42 and ai/analyst.py 36–98 add a positive AST policy and regenerate SQL. Existing DuckDB external access and extensions remain disabled. SQLAlchemy queries bind inputs. storage/store.py 130–144 uses fixed migration identifiers. Generic SQL connector at ingestion/universal_loader.py 534+ is trusted offline functionality only. Keep it off public routes.|
|15|JWT vulnerabilities|High|Already Protected|api/auth.py 71–135 verifies HS256, required claims, issuer, audience, expiration and live session binding. Added strict ID formats and invalid-claim handling.|
|16|Rate limits and DoS|High|Fixed|api/guards.py 26–134, storage/jobs.py 35–117, api/main.py 149–184, 991. Previously unbounded queue and inputs. Per-IP fixed windows, two heavy HTTP slots, one background worker plus four queued, 64 completed jobs, bounded ML and forecast settings. Distributed enforcement pending.|
|17|Row-level security|High|Pending|storage/store.py 109–144, 184–204. Existing ownership is application-level. No RLS changes. Design transaction-local user identity, isolated demo and worker roles, restricted non-owner application role and pool reset tests before enabling policies. Verify production grants and backups separately.|
|18|Predictable tokens|Medium|Already Protected|api/auth.py 41–82 uses random development secret and fresh UUID session IDs. Production requires a stable secret. No password reset tokens.|
|19|CSRF|Medium|Already Protected|lib/api/client.ts 44–52 omits cookies, attaches an explicit bearer and disallows redirects. Revisit CSRF tokens and SameSite if moving to cookies.|
|20|CORS misconfiguration|Medium|Fixed|api/main.py 199–225 and render.yaml narrow methods, headers and production origins to configured HTTPS sites. Local HTTP remains for development. Verify actual Render configuration.|
|21|SSRF / outbound destination|High|Fixed|ai/analyst.py 296–377 previously accepted HTTP provider URLs. Exact configured HTTPS host and port, no URL credentials, query, fragment or redirects. Endpoint is administrator-controlled. Restrict network egress separately.|
|22|Insecure session management|High|Pending|providers/auth.tsx 16–65. Tab storage supports refresh but remains readable to scripts. Revocable eight-hour tokens, explicit logout, no referrer and hashed inline script policy reduce exposure. Consider same-site HttpOnly sessions with CSRF protection.|
|23|OAuth / SSO|—|Not Applicable|Email and password only.|
|24|Prototype pollution|Medium|Unverified|components/charts/EChartBox.tsx 27–49 remaps chart options. No general proof of safe third-party merging. Reject untrusted chart configurations and review future imports.|
|25|Regular expression DoS|High|Fixed|validation/safe_pattern.py 1–18, constraints.py 309–317, contracts.py 100–112 and contextual_rules.py 46–51, 115–118. Replaced Python backtracking on user-defined predicates with bounded RE2 patterns. Test existing custom patterns before release.|
|26|WebSocket hijacking|—|Not Applicable|No application WebSocket endpoints in API router.|
|27|Server-side template injection|—|Not Applicable|No user-provided templates executed. HTML export encoding addressed under 11.|
|28|Dependency vulnerabilities|Medium|Fixed|frontend-next/package.json and lockfile upgrade ECharts to 6.1.0 for GHSA-fgmj-fm8m-jvvx. Dependabot weekly configuration and workflow checks added. Recheck each release because Python dependencies are not fully locked.|
|29|Mass assignment|Medium|Fixed|api/auth.py 25–37 and api/main.py 97–102, 884–896. Reject unexpected account and project fields. Server sets owner and approver. Analytical payloads remain data, never arbitrary ORM writes.|
|30|Security misconfiguration|Medium|Fixed|api/guards.py 72–133, api/main.py 199–225, storage/jobs.py 90–104. Generic SQL, job and API errors, category/status logging, API security headers, production OpenAPI disabled. Docker runs unprivileged. Edge headers in next.config.ts and script hashes from scripts/static-csp.mjs require deployment verification.|

## Verification

- Local Python 3.12 with a disposable PostgreSQL 16 instance and SQLite. All 225 tests passed, three warnings. Includes 11 new tests in tests/test_security_hardening.py and ownership/duplicate/re-upload coverage in tests/test_account_isolation.py. PostgreSQL persistence was also tested separately. This was a loopback database without production TLS.
- Anonymous demo creation and preview with pipeline disabled succeeded for Manufacturing (10,000), Banking (45,211), Retail (50,783) and Synthetic (10). No production dataset or registration was used.
- All seven frontend tests, TypeScript and production static build passed locally (28 pages), including a build configured with the Render API URL. The static host warning about custom headers is expected. Check edge delivery separately.
- npm audit initially reported one moderate ECharts finding and zero findings after upgrade. pip-audit found no known advisories for 30 explicitly selected installed packages with dependency resolution disabled. This does not cover every transitive package or the live environment.
- An initial broad history scan returned seven candidate lines (two example database URIs, four token-like fragments embedded in longer words and one PEM marker). Refined checks distinguish credential boundaries and check for actual key data following a PEM label. The follow-up full-history scan identified one standalone PEM marker with adjacent key-like data in a vendored dependency. GitHub commit inventories show historical .venv/Lib/site-packages paths. No association with a live DecisionIQ credential has been established. Current workspace and exported frontend scans found zero matching patterns. The secret-check job correctly remains red. Block release until independently classified. If genuine, revoke and replace the credential with owner approval, check access logs and plan coordinated history remediation. The full-history job scans visible Git patches and the workspace using signature matching. It cannot detect all secrets, deleted branches, encrypted content or unrecognized formats. No credential values are included here.

- GitHub Actions run [51738730364](https://github.com/ossaui/DecisionIQ/actions/runs/51738730364) on f938705 passed backend tests, PostgreSQL integration and frontend build. The historical signature check failed. All inline script hashes were independently checked in 29 locally exported HTML files (including the error page).
- Before release, review the flagged dependency in a restricted checkout without printing key data. Compare the file against the corresponding authenticated upstream package release. A verified public test fixture can be documented and exempted by exact file identity only. Never exempt an entire vendor directory. If use cannot be excluded, treat it as exposed. Obtain owner approval before rotation or changing shared history.

## Remaining risks and release checks

1. Keep production unchanged until owner approval. Follow [deployment verification](DEPLOYMENT.md#security-release-checklist) on staging. Test two real browser sessions, charts, themes, CSP, login, logout, upload and export. Confirm no CSP changes by the CDN. Direct static file serving cannot set framing or HSTS headers by itself.
2. New limits are operational defaults for a small instance. Files 25 MiB, JSON 8 MiB, frames 96 MiB, 250k rows, 512 columns and 5M cells. Upload, AI and analysis allow 12, 20 and 60 requests per minute per visible IP. NAT and proxies may group users. Enforce distributed client and account limits at scale. DuckDB interruption after five seconds is cooperative. Parsing and ML can allocate memory before limits are checked. Move both to isolated workers with OS budgets before accepting arbitrary large or sensitive files.
3. Review custom SQL, legacy SQLite views and Python regex features for compatibility. Some unsupported expressions now fail closed. Verify database TLS, backups, retention, expiry, restore drills and database role permissions. Review sensitive fields in provider summaries. Leave AI credentials unset where external processing is prohibited.
4. Read-only Render metadata showed an empty external IP allowlist and a temporary Free database expiring 24 January 2027 IST. Free PostgreSQL lacks managed backups. Plan an authorized encrypted export and test a restore before expiry. Live database grants, access log retention, browser behavior, provider account security, Docker runtime and independent penetration testing remain unverified. Require a privacy review, data deletion policy and incident response process before accepting confidential commercial data.

## Deferred commercialisation

No plans, payments, credits or checkout enabled. Proposed ₹199 / 10, ₹299 / 30 and ₹399 / 60 uploads remain deferred. Future implementation must resolve pricing and entitlements server-side, verify payment status and amount with the provider, authenticate timestamped webhooks, deduplicate provider event and transaction IDs, reserve quota atomically with upload registration, and reconcile failed uploads, refunds and chargebacks.

### Operational references

- [Render internal PostgreSQL TLS](https://render.com/docs/postgresql-creating-connecting) and [free database limitations](https://render.com/docs/free)
- [Amplify Next.js response headers](https://docs.aws.amazon.com/amplify/latest/userguide/custom-headers.html)
- [ECharts advisory](https://github.com/advisories/GHSA-fgmj-fm8m-jvvx) and [OWASP upload controls](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html)

# PostgreSQL standby runbook

For a small DecisionIQ deployment, Render Postgres remains authoritative during
mirror mode. This is a verified periodic snapshot, not synchronous replication.
The free backend can sleep. Changes, including logouts and deletions, can lag
by 15 minutes or longer when sleeping or disconnected. Never route traffic to
the mirror without a final fenced copy. Keep independent encrypted backups.

Only on the backend, keep DATABASE_URL on the original Postgres database and
set DECISIONIQ_NEON_URL to the direct Neon PostgreSQL URI of an app-specific
role with CREATE in an empty public schema. Use sslmode=verify-full,
sslrootcert=system (libpq 17+) and channel_binding=require. Avoid poolers for
the session lock. Keep JWT_SECRET_KEY unchanged. No credentials belong in Git.
Set DECISIONIQ_NEON_MODE=mirror and deploy. Omit the flag for ordinary single-DB
operation. Monitor logs for snapshot failures. Check on Neon with

    SELECT phase, verified_at FROM public.decisioniq_standby;

Expect mirror and a recent timestamp. Verify all six table counts against the
manifest before scheduling downtime. The manifest contains counts and SHA-256
digests, not recoverable backups. Updates to any row recopy its whole table and
dependent tables. Watch Neon storage, compute and cross-region transfer. Increase
the interval or use managed replication before large-scale use. Schema changes
need coordinated migration. A table mismatch or independent edits stop copying.

## Cutover before expiry

1. Confirm a successful recent snapshot and a reachable source. Arrange a quiet
   maintenance window. Drain jobs and writes. Confirm the deployed revision
   supports promotion and there are no unrelated pending releases.
2. Keep both URLs unchanged. Set DECISIONIQ_NEON_MODE=promote and redeploy.
   Startup locks all six source tables against writes, installs write-blocking
   triggers and verifies the final snapshot. Reads can continue. Old processes
   may receive write errors during the handoff. Never use mode off with the old
   URL after promotion.
3. Check for phase primary on Neon, a healthy backend and successful account,
   dataset and upload checks. The process now uses Neon. With promote still set,
   restarts check the primary marker on Neon without connecting to Render's DB.
   Retain the original URL unchanged until ready to retire that configuration.
   To finalize, use the verified direct Neon URI for DATABASE_URL and switch
   DECISIONIQ_NEON_MODE to off in the same deploy. Remove the redundant secret
   after verifying the service. Do not delete the original database as part of
   this procedure.

If the final copy fails before the target commits, the source transaction rolls
back. Inspect both sides before taking action. If phase is ready, the source
may be fenced. Retry promote with the same URLs before expiry. If primary,
never resume writes on Render or overwrite Neon. Reverting to the source after
new writes requires a separate reverse migration. There is no automatic
failover on network errors. A stale restore could re-enable revoked sessions.

Run pytest tests/test_pg_standby.py with DECISIONIQ_TEST_PG_ADMIN set to a
local postgresql+psycopg URL with CREATEDB. Tests create disposable databases.

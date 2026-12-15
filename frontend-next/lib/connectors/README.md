# Connector extension points

Phase 2 defines the data contract and the adapter interface. It does not implement Grafana or Superset.

## What exists

- `types.ts` defines `AnalyticalContract`, the stable shape that both BI tools will consume.
- `grafana.ts` and `superset.ts` declare the optional service, its license, and the environment variables it will need.
- `registry.ts` lists the adapters.
- `buildReadModel()` converts a DecisionIQ dataset contract into a JSON-serializable read model.
- `healthCheck()` reports that the service is not configured. It makes no network call.

## What does not exist

- No Grafana API client.
- No Superset guest-token flow.
- No dashboard provisioning.
- No database migration.
- No new service in `docker-compose.yml`.

## Phase 3 rules

1. Both services stay optional. The core app must run without them.
2. Do not run Grafana and Superset at the same time on the 16 GB laptop.
3. Use only free and open-source editions: Grafana OSS (AGPL-3.0) and Apache Superset (Apache-2.0).
4. Read from the standardized contract. Do not add vendor-specific fields to the core API.
5. Keep credentials in environment variables. Never commit them.

# Runbook — Website-to-Agent MCP Bridge (pilot)

Author: divyuuu

## Services

- Everything locally: `pnpm dev:all` (fixture, API, MCP on one database; Ctrl+C stops all three).
- Admin API: `pnpm dev` (port `API_PORT`, default 3000). Health: `GET /health`, `GET /ready`. UI: `/admin`.
- MCP server: `pnpm mcp:dev` (port `MCP_PORT`, default 3001). Health: `GET /health`. Tools: `POST /mcp` with `x-mcp-key`.
- Fixture site (local testing only): `pnpm fixture:dev` (port `FIXTURE_PORT`, default 4100, login demo/demo123).
- Database: one SQLite file at `DATABASE_PATH` (default `./data/app.db`). A relative path is resolved against the
  repo root, so the API, the MCP server and the scripts always open the same file. Each process logs the path at start.
- Configuration: `.env` at the repo root is loaded by every entrypoint; shell variables win.

## Backup and restore

```sh
cp ./data/app.db ./backups/app-$(date +%F).db
# restore
cp ./backups/app-<date>.db ./data/app.db
pnpm db:migrate
```

`*.db` files are never committed. Only `packages/database/migrations/*.sql` are versioned.

## Credentials

- First owner key: `pnpm keys:create-owner --tenant <id> [--name <label>]`. Printed once; audited as `key.create` by `cli`.
- More keys: `POST /mcp-keys { name, role }` as owner. The plaintext is returned once — store it in the secret manager immediately.
- Rotate: create a new key, switch the client, then `POST /mcp-keys/:id/revoke`.
- Revoked or unknown keys get 401 on both API and MCP.
- `x-tenant-id` header bootstrap: only when `NODE_ENV=development` (or `ALLOW_HEADER_AUTH=true`), and never for a
  tenant that has an active owner key. Keep `NODE_ENV=production` (or `ALLOW_HEADER_AUTH=false`) on any shared host.

## Kill switch drill (tested in `hardening.test.ts` and `apps/mcp-server/src/parity.test.ts`)

```sh
POST /workflows/:id/disable      # owner only, audited as workflow.disable
POST /connections/:id/disable    # owner only, audited as connection.disable
POST /workflows/:id/enable       # owner only, audited as workflow.enable
POST /connections/:id/enable     # owner only, audited as connection.enable
```

A disabled workflow or connection disappears from MCP `tools/list` and every call fails closed, on the API
(409 `workflow_disabled` / `connection_disabled`) and over MCP alike: both use the same execution service.

## Versions and approval

- Each workflow version is `proposed`, then `approved` or `rejected` by an owner, and never edited afterwards.
- The tool serves the highest approved version. Proposing v(n+1) keeps v(n) live until v(n+1) is approved.
- Only one version can wait for review at a time. `GET /workflows/:id` lists every version with its status,
  approver (`approved_by`) and time.
- Migration `004_version_lifecycle.sql` backfilled existing rows from the old workflow status and the audit log.

## Retention

- Logs/traces: 7 days. Downloads: 24 hours or less. No traces or downloads are committed.
- Executions: `EXEC_RETENTION_DAYS` (default 90). Run `pnpm retention` to delete old `execution_runs`.
- Audit events: retained indefinitely (append-only, no update/delete paths).

```sh
pnpm retention
```

## Monitoring

- `GET /metrics` (any authenticated role): executions by status, p50/p95 durations, per-version breakdown, auth-failure and rate-limit counters.
- Structured JSON lines on stdout for `execution`, `auth.failure`, `rate_limited` (all redacted).
- Rate limits: `EXEC_RATE_LIMIT_PER_MIN` (default 30), `EXEC_MAX_CONCURRENT` (default 2) per tenant. Limited callers get 429 + `retry-after`.
- Execution timeout: `EXEC_TIMEOUT_MS` (default 30000).

## Incident response

1. Leaked key: revoke it, check `audit_events` for `execution.run` rows with `actor = key:<id>`, rotate.
2. Cross-tenant suspicion: run `pnpm test` (negative isolation tests), inspect `audit_events` for key/workflow changes.
3. Unintended action: disable the workflow/connection first, then investigate the execution row + duration before re-enabling with a new approved version.

## Regression rule

Every approved workflow keeps a repeatable test: schema test + runner test (verified extraction) + API execution test + MCP call test. A repair ships as a new workflow version, never an in-place edit.

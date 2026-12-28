# Runbook — Website-to-Agent MCP Bridge (pilot)

Author: divyuuu

## Services

- Everything locally: `pnpm dev:all` (fixture, API, MCP on one database; Ctrl+C stops all three).
- API and dashboard: `pnpm build` once, then `pnpm dev` (port `API_PORT`, default 3000). Health: `GET /health`, `GET /ready`.
  Dashboard: `/app`. If it answers 503 "not built yet", run `pnpm build` and restart the API.
- MCP server: `pnpm mcp:dev` (port `MCP_PORT`, default 3001). Health: `GET /health`. Tools: `POST /mcp` with `x-mcp-key`.
- With Docker: `docker compose up -d --build --wait` starts everything, `docker compose logs -f api mcp` shows the logs, and
  `docker compose exec api pnpm <command>` runs any command below. On a server: [Deploy on AWS Lightsail](deploy-lightsail.md).
- Stopping (`SIGTERM`, Ctrl+C, `docker compose stop`) finishes running requests first.
- Fixture site (local testing only): `pnpm fixture:dev` (port `FIXTURE_PORT`, default 4100, login demo/demo123).
- Database: one SQLite file at `DATABASE_PATH` (default `./data/app.db`). A relative path is resolved against the
  repo root, so the API, the MCP server and the scripts always open the same file. Each process logs the path at start.
- First setup: `pnpm env:init` creates `.env` with a new `ENCRYPTION_KEY`. It never changes a key that is already there.
- Configuration: `.env` at the repo root is loaded by every entrypoint; shell variables win.

## Backup and restore

```sh
pnpm backup                               # the services can keep running
pnpm restore ./backups/app-<date>.db      # stop the services first
```

- `pnpm backup` writes one checked copy per day to `BACKUP_DIR` and deletes copies older than `BACKUP_KEEP_DAYS`.
  In Docker, the `backup` service does this at the start and every 24 hours, followed by `pnpm retention`.
- **Do not copy `app.db` by hand while the services run.** The newest data is in `app.db-wal` until SQLite moves it, so
  the copy would miss it.
- `pnpm restore` checks the copy before it touches anything, and keeps the replaced database next to the new one.
- With Docker: see [Deploy on AWS Lightsail](deploy-lightsail.md#backups).

Back up `ENCRYPTION_KEY` separately from the database, in your secret manager. Without it a restored database works,
except that saved website sign-ins have to be entered again.

`*.db` files are never committed. Only `packages/database/migrations/*.sql` are versioned.

## Credentials

- First owner key: `pnpm keys:create-owner --tenant <id> [--name <label>]`. Printed once; audited as `key.create` by `cli`.
- More keys: `POST /mcp-keys { name, role }` as owner. The plaintext is returned once — store it in the secret manager immediately.
- Rotate: create a new key, switch the client, then `POST /mcp-keys/:id/revoke`.
- Revoked or unknown keys get 401 on both API and MCP.
- `x-tenant-id` header bootstrap: only when `NODE_ENV=development` (or `ALLOW_HEADER_AUTH=true`), and never for a
  tenant that has an active owner key. Keep `NODE_ENV=production` (or `ALLOW_HEADER_AUTH=false`) on any shared host.

## Websites and their sign-ins

- Public websites start as `pending`. Nothing opens them until an owner approves them (dashboard, **Websites**). Before
  approving, read the website's terms and `robots.txt`: approving states that you may automate it.
- Sign-in details are write-only. To change them, save new ones; there is no way to read them back.
- Use an account made for this purpose, with as few rights as the website allows.
- Changing `ENCRYPTION_KEY` makes saved details unreadable. Runs that need them fail until an owner saves them again.
- A run with status `blocked_for_auth` means the website refused the details, or none are saved.
- Page loads on one public website are at least `SITE_REQUEST_INTERVAL_MS` apart (default 1 second), counted
  separately in the API and in the MCP server.
- In production, websites on the server itself are refused. To allow one internal website, list its exact origin in
  `INTERNAL_SITE_ORIGINS`; this skips the private-address check for that origin only.
- Audit actions: `connection.create`, `.approve`, `.refuse`, `.disable`, `.enable`, `.sign_in_save`, `.sign_in_remove`.

## AI drafting

- Off by default. To turn it on, set `MODEL_API_KEY` (an Anthropic API key made only for this) in `.env` and restart the API.
  To turn it off, remove the key and restart: the button disappears and the endpoint answers 503 `ai_disabled`.
- Set a spend limit for that key in the Anthropic Console. `AI_DRAFTS_PER_DAY` (default 20 per tenant) limits requests; each
  request makes at most two model calls.
- The default model, `claude-opus-5-6`, needs 30-day data retention on the Anthropic account. For an account with zero data
  retention, choose a model that supports it with `MODEL_NAME`.
- Sent to the provider: the user's sentence and names from the inspected page. Not sent: values in tables and lists,
  passwords, keys. The README lists it in full.
- Every request is stored in `ai_drafts`: who, the sentence (redacted), model, prompt version, tokens, estimated cost, result.
  Cost is an estimate from list prices, and empty for models without a known price.
  Total for the last 30 days:

  ```sql
  SELECT tenant_id, COUNT(*), SUM(input_tokens), SUM(output_tokens), SUM(cost_usd)
  FROM ai_drafts WHERE created_at > datetime('now', '-30 days') GROUP BY tenant_id;
  ```
- Answers: 422 = no usable draft (the message says why), 429 `ai_quota_reached` = daily limit, 503 = the provider refused the
  key, has a billing problem, or cannot be reached. Details are in the `ai_draft.error` log line.
- Audit action: `workflow.draft_ai`. Versions that started from a draft say "Drafted with AI" in the review.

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
- Migration `007_ai_drafts.sql` added the `ai_drafts` table and a link from a version to its draft.
- Migration `006_public_sites.sql` added website approval and encrypted sign-ins. Websites connected before it stay active.
- Migration `005_dashboard.sql` added stored results, stored errors and the `inspections` table. Runs from before it show no result.
- Migration `004_version_lifecycle.sql` backfilled existing rows from the old workflow status and the audit log.

## Retention

- Logs/traces: 7 days. Downloads: 24 hours or less. No traces or downloads are committed.
- Runs that a crashed server left as "running" are closed as failed by the same command, after one hour.
- Executions: `EXEC_RETENTION_DAYS` (default 90). Run `pnpm retention` to delete old `execution_runs`.
- Page inspections and AI drafts: same age limit, deleted by the same command. A version keeps saying that it was drafted with AI.
- Stored run results: redacted, at most 64 KB each, deleted together with their run. They can contain data shown on the
  connected website, so lower `EXEC_RETENTION_DAYS` if that data is sensitive.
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

1. Leaked key: revoke it (dashboard, **API keys**), check the audit log (dashboard or `GET /audit-events?action=execution.run`) for that key, rotate.
2. Cross-tenant suspicion: run `pnpm test` (negative isolation tests), inspect `audit_events` for key/workflow changes.
3. Leaked website password: change it on the website, save the new one under **Websites**, and check the audit log for `connection.sign_in_save`.
4. Leaked `MODEL_API_KEY`: revoke it in the Anthropic Console, put a new one in `.env`, restart the API.
5. Unintended action: disable the workflow/connection first, then investigate the execution row + duration before re-enabling with a new approved version.

## Regression rule

Every approved workflow keeps a repeatable test: schema test + runner test (verified extraction) + API execution test + MCP call test. A repair ships as a new workflow version, never an in-place edit.

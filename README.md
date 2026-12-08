# Website-to-Agent MCP Bridge

Author: divyuuu

Turn an existing website into a small set of reliable, permission-aware tools that AI agents can call through the Model Context Protocol (MCP), without rebuilding the website.

A human connects a site, describes a read-only task as a declarative workflow, and approves a pinned version. The approved version becomes an MCP tool for that tenant, with role-based API keys, an audit log, rate limits and redacted errors.

## Status

Phase 7 (fix and stabilize). Progress and evidence live in `phases/` (start with `phases/00-overview.md`).

## Quick start

Requires Node 22.13+ and pnpm 10.

```sh
pnpm install
pnpm --filter @website-to-agent/workflow-engine exec playwright install chromium   # once
cp .env.example .env        # optional; defaults work locally
pnpm db:migrate
pnpm dev:all                # fixture :4100, API + /admin :3000, MCP :3001, one shared database
```

Open http://localhost:3000/admin and follow the five steps. Then connect an agent: see [docs/connect-your-agent.md](docs/connect-your-agent.md).

Individual services: `pnpm fixture:dev`, `pnpm dev` (API), `pnpm mcp:dev`. All of them load `.env` and use the same database file.

## Checks

```sh
pnpm lint
pnpm typecheck
pnpm test         # unit + integration (real Chromium runs)
pnpm test:e2e     # /admin end to end at 1440px and 390px, axe, console errors
```

## Auth

- Every API and MCP request uses an API key in the `x-mcp-key` header. Roles: `owner` (keys, approve, disable/enable), `operator` (workflows, executions), `viewer` (read only).
- First owner key: `pnpm keys:create-owner --tenant <id>` (printed once, stored as a SHA-256 hash).
- Local development only: with `NODE_ENV=development`, the `x-tenant-id` header bootstraps a tenant until it has an owner key. It is off everywhere else (`ALLOW_HEADER_AUTH=false` forces it off).

## Database

One SQLite file at `DATABASE_PATH` (default `./data/app.db`, resolved against the repo root). Never committed. Forward-only migrations in `packages/database/migrations/`.

## Structure

- `apps/api` — REST API, `/admin` guided setup, health/readiness
- `apps/mcp-server` — MCP Streamable HTTP endpoint (`POST /mcp`), per-tenant tools
- `packages/execution` — the one execution path for API and MCP (roles, kill switch, approval, limits, audit, redaction)
- `packages/workflow-engine` — workflow schema, version lifecycle, Playwright runner with origin guard
- `packages/tool-registry` — approved workflow versions mapped to MCP tools
- `packages/auth` — API keys, roles, owner-key CLI
- `packages/database` — SQLite migrations, tenant-scoped helpers
- `packages/config`, `packages/contracts`, `packages/secrets`, `packages/observability`, `packages/rate-limit`
- `packages/inspection` — Playwright page inventory (`pnpm inspect --url http://localhost:4100/`)
- `packages/test-fixtures/site` — local demo school site (login demo/demo123)
- `e2e/` — Playwright end-to-end tests
- `docs/` — runbook, connect-your-agent
- `phases/` — phase-wise build memory, source of truth for progress

## License

MIT — (c) divyuuu. See LICENSE.

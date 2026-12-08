# Phase 7 — Fix + Stabilize

Status: IN_PROGRESS
Branch: fix/phase-7-stabilize
Started: 2026-12-08
PR: —
Approved by owner 2026-12-08: start of phase, new dev dependencies `@playwright/test` + `@axe-core/playwright`, header auth off by default (P7-4), per-version approval migration (P7-5).
Author: divyuuu

## Goal

Fix every defect in `phases/AUDIT.md` and reach a fully green baseline that later phases can trust: one command starts a working local stack, API and MCP enforce the same rules, and CI runs real browser E2E tests. Phases 4, 5 and 6 close when this phase merges.

## Scope IN

| Item | Fix | Audit ref |
|---|---|---|
| P7-1 | Release the execution slot on every exit path (`try/finally` around the whole handler after `begin`). Rewrite the rate-limit test so it no longer depends on the leak. | B1, B15 |
| P7-2 | **One shared execution service** (new module in `packages/workflow-engine` or a small `packages/execution`) used by both `POST /executions` and MCP `tools/call`. It covers: approved-version lookup, connection and workflow kill switch, role check (operator+), limiter, `execution_runs` row, `audit_events` row, redacted error. `tool-registry` also filters out disabled connections. | B2, B5, B7 |
| P7-3 | Single DB path: resolve a relative `DATABASE_PATH` against the repo root, and load `.env` via Node's built-in `process.loadEnvFile` (no new dependency). Add `pnpm dev:all` to start fixture, API and MCP together (script only, no new dependency). | B3 |
| P7-4 | `ALLOW_HEADER_AUTH` defaults to **off** unless `NODE_ENV=development`. Header auth may only bootstrap a tenant that has no keys. Add `pnpm keys:create-owner --tenant <id>`, which prints the key once. | B4 |
| P7-5 | Per-version lifecycle: migration `004` adds `status`, `approved_by`, `approved_at` to `workflow_versions` and backfills existing approved rows. Proposing v(n+1) on an approved workflow keeps v(n) live until v(n+1) is approved. MCP always resolves the latest **approved** version. Add re-enable for disabled workflows and connections (owner, audited). Audit `propose` and `reject`. | B6 |
| P7-6 | Zod-parse every request body, param and query in `apps/api`. Inputs must be strings. Pass MCP error text through `redactError`. | B12 |
| P7-7 | Runner request guard: `page.route` blocks any request or redirect outside the connection origin. Add security tests: off-origin redirect, off-origin link click, prompt-injection text in page content returned as data only, oversized input, unauthenticated calls. | Phase 6 gaps |
| P7-8 | Connect a real agent: document and verify a Claude Code (`claude mcp add --transport http … --header "x-mcp-key: …"`) and Claude Desktop config against the local MCP endpoint. Owner runs the manual check. | Phase 4 gap |
| P7-9 | `extract` maps `fields` to table columns by header text and returns `[{field: value}]` objects. Behavior change: approved v1 definitions must keep working, so new behavior applies only to definitions that opt in with `extract.columns`. | B8 |
| P7-10 | `/admin` fixes: 390 px clipping, refresh the workflow list after wizard actions, and let step 2 pick an existing workflow. | B9, B13, B14 |
| P7-11 | E2E harness: `@playwright/test` + `@axe-core/playwright` (**new dev dependencies, need approval**), `pnpm test:e2e` covering the `/admin` happy path and error paths at 1440 px and 390 px, axe serious/critical = 0, zero console errors. CI runs it. | UI coverage gap |
| P7-12 | Remove the broken `infra/compose.yaml`. Phase 11 adds a working one. | B11 |
| P7-13 | Resolve the untracked `packages/discovery` WIP per the owner's decision (park it on its own branch or delete it), so the working copy installs and typechecks again. | B10 |
| P7-14 | Docs: README quick start that works, `engines.node >=22.13`, PR links #1–#11 in the phase files, runbook updates for owner-key bootstrap and the shared DB. | Claimed-but-missing |

## Scope OUT

- No new product features, no dashboard, no AI, no real sites.
- No changes to the MCP tool names or input schemas for existing approved workflows.

## Acceptance criteria

1. Every B1–B15 item in `AUDIT.md` has a regression test that failed before its fix and passes after.
2. A fresh clone running `pnpm install && pnpm db:migrate && pnpm dev:all` lets you create a workflow in `/admin`, create a key, and call the tool from a real MCP SDK client, with no manual DB path.
3. API and MCP produce identical `execution_runs` and `audit_events` rows for the same call. Disabled connections and workflows fail closed on both. Viewers can't execute on either.
4. An approved v1 keeps serving MCP while v2 is proposed. After v2 is approved the tool runs v2 under the same name.
5. `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm test:e2e` are green locally and in CI. No skipped tests.
6. `/admin` passes the `ui-test` skill at 1440 px and 390 px: no clipping, no console errors, axe serious/critical = 0.
7. Owner confirms Claude Code (or Claude Desktop) lists and calls `search_students`.

## Test plan

- Unit: limiter release paths, execution service (each guard), header-auth policy, version resolution, extraction mapping, URL/route guard.
- API integration, per route: success, 400 validation, 401, 403 role, 404 cross-tenant, 409 state; new re-enable and versioning routes.
- MCP: real SDK client for list, call, viewer denied, disabled connection, audit row written, error redaction, rate limit.
- Migration: `004` on a copy of a pre-audit DB, with existing approved workflows still callable.
- E2E: `/admin` full flow plus error states, desktop and mobile, axe, console.

## Human checkpoints

- Approve the new dev dependencies `@playwright/test` and `@axe-core/playwright`.
- Approve the behavior changes: header auth off by default (P7-4), per-version approval migration (P7-5).
- Decide what happens to the `packages/discovery` WIP (P7-13).
- Run the Claude Code / Claude Desktop manual check (P7-8).
- Approve the merge.

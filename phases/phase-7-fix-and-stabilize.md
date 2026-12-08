# Phase 7 — Fix + Stabilize

Status: BLOCKED_NEED_HUMAN (code complete, waiting on the owner: see "Blocked" below)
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

## Blocked (2026-12-08)

All code work for P7-1 to P7-7, P7-9 to P7-12 and P7-14 is done and verified (evidence below). Three items need the owner:

1. **P7-8 manual check (acceptance 7).** With the branch checked out: `pnpm install && pnpm db:migrate && pnpm dev:all`, approve `search_students` in `http://localhost:3000/admin`, create an `operator` key (Advanced tools), then
   `claude mcp add --transport http website-to-agent http://localhost:3001/mcp --header "x-mcp-key: <key>"` and ask Claude Code to look up STU-002 with `search_students`. Report whether it listed and called the tool. Full steps: `docs/connect-your-agent.md`.
2. **P7-13 decision (AUDIT B10).** The untracked `packages/discovery/` and `final_phases/` in the owner's working copy still break `pnpm install --frozen-lockfile` there. Choose: park them on their own branch (e.g. `wip/discovery`, not merged), or delete them. Nothing was touched yet.
3. **Merge approval** for the Phase 7 PR once CI is green.

## Evidence (2026-12-08)

Environment: Windows 11, Node v22.16.0, pnpm 10.0.0, Playwright/Chromium 1.64.1. Commands run in this session on `fix/phase-7-stabilize`.

### Regression tests written first and run against the unfixed code

`pnpm vitest run` on the four new regression files before any fix: **20 failed, 6 passed** (the 6 cover behavior that was already right and is now locked in). Then E2E against the unchanged `/admin`: **12 of 12 failed**.

| Audit item | Regression test | Before the fix | After |
|---|---|---|---|
| B1 limiter leak | `apps/api/src/regressions.test.ts` "B1"; `packages/execution` "releases the concurrency slot on every path" | `[404,404,429,429,429,429,429]` | `[404,404,404,404,400,400,400]` |
| B2 MCP ignores disabled connection | `apps/mcp-server/src/regressions.test.ts` "B2"; `tool-registry` "hides tools…"; `parity.test.ts` "fails closed…" | tool listed after disable | not listed, call refused, no run row |
| B3 three databases | `packages/database/src/path.test.ts`; `packages/config/src/index.test.ts`; fresh-clone run below | `'./data/app.db'` (relative) | absolute repo-root path, same from any cwd |
| B4 header owner of any tenant | API regressions "B4" ×2; `owner-key.test.ts`; `keys.test.ts` bootstrap | `200` for both | `401` outside development and once an owner key exists |
| B5 MCP not audited | MCP regressions "B5"; parity "identical rows" | `[]` audit rows | one `execution.run` per call, actor `key:<id>` |
| B6 no v2 after approval | API regressions "B6" ×3; parity "v1 while v2 proposed"; `migration-004.test.ts` | `409` propose, `404` enable | v2 proposed while v1 serves; re-enable audited |
| B7 viewer executes over MCP | MCP regressions "B7"; parity "refuses viewers" | call succeeded | `forbidden`, no run row |
| B8 mislabeled extract | `runner-security.test.ts` "maps fields to columns…" ×3 | unmapped arrays | `{student_id, name, results}` objects (opt-in `extract.columns`) |
| B9 390 px clipping | `e2e/admin.spec.ts` (every checkpoint at 390 px) | `h2#step1Title outside viewport (37..665 of 390)` + 6 more | no offenders |
| B12 raw errors / non-string input | API regressions "B12" ×2; MCP "B12"; execution "redacts runner errors" | `200` with Playwright error; key text in MCP error | `400 invalid_input`; `[redacted]` |
| B14 cannot reuse a workflow | e2e "continues an existing workflow" | picker missing (count 0) | continues to step 5 and runs |
| B15 weak rate-limit test | rewritten `hardening.test.ts` + API regressions "B15" | old test accepted `409` | strict `200` then `429` + `retry-after` |
| P7-7 origin guard | `runner-security.test.ts` (redirect, link click, subresource, injection, oversized) | off-origin server hit (`/steal?via=redirect`, `/pixel.png`) | zero off-origin hits |

Not shown failing first: **B13** (the before-run of the happy-path E2E stopped earlier at an axe contrast failure; the stale list itself was reproduced in the audit), **B10/B11** (no code test: B11 is a file removal, B10 is the owner's decision above).

### Found and fixed during this phase

- **Redirects bypassed `page.route`**: `route.continue()` follows redirects inside the browser; the off-origin server was hit. The guard now fetches on-origin requests with `maxRedirects: 0` and checks every `Location`.
- **`__name is not defined` under `pnpm dev`**: a function passed to `page.evaluate` was wrapped by tsx/esbuild; every extract step failed in the real app while unit tests passed. Caught by the first E2E run; fixed by sending source text, with a unit test.
- **Primary button contrast 3.6:1** (axe serious) and **unfocusable scrolling step rail** on mobile (axe serious): fixed.

### verify (final code, 2026-12-08)

| Gate | Result | Time | Notes |
|------|--------|------|-------|
| Install (`--frozen-lockfile`) | PASS | 2s | |
| Lint | PASS | 6s | |
| Typecheck | PASS | 8s | |
| Unit (packages) | PASS | 19s | 67 tests |
| API integration | PASS | 10s | 19 tests |
| MCP contract + parity | PASS | 22s | 10 tests |
| E2E | PASS | 83s | 12 tests (6 flows × 1440 px and 390 px), axe serious/critical 0, 0 console errors |
| Build | NOT CONFIGURED | – | no build step until Phase 8 (apps run via tsx) |
| Migrations ×2 on a temp DB | PASS | 3s + 3s | idempotent |
| Skipped tests | PASS | – | none |
| Secrets in diff | PASS | – | only two deliberate fake keys (`w2a_0123456789abcdef…`) used by redaction tests |

Overall: PASS. Total 96 Vitest tests + 12 E2E tests.

### Fresh clone (acceptance 2)

`git clone` of the branch → `pnpm install --frozen-lockfile` → `pnpm db:migrate` → `API_PORT=3100 MCP_PORT=3101 FIXTURE_PORT=4200 pnpm dev:all` (spare ports; no `DATABASE_PATH` set):
- all three processes logged the same `<clone>/data/app.db`; no `apps/*/data` directories were created;
- Playwright drove `/admin`: connect → create → propose → approve → run = `succeeded`, 0 console errors; created an `operator` key in Advanced tools;
- MCP SDK client with that key: `tools/list → ["search_students"]`, `tools/call` STU-002 → `succeeded`, `{"student_id":"STU-002","name":"Diya Patel","results":"Math:76, English:84"}` in 1013 ms;
- DB: 2 `execution_runs` (succeeded), audit `workflow.propose`, `workflow.approve`, `execution.run` ×2 (the MCP one under `key:<id>`), `key.create`;
- `pnpm keys:create-owner --tenant default` printed an owner key; the `x-tenant-id: default` header then got `401`; an invalid tenant id exits with usage;
- killing the fixture process made `dev:all` stop the API and MCP and release all three ports.

### UI check (ui-test)

Screenshots for every step at 1440 px and 390 px are in `test-results/ui/` (CI uploads them as the `ui-screenshots` artifact). Reviewed by eye: no clipping, readable contrast, result table with labelled columns, mobile picker stacked full width. Full-page captures are taken from the top of the page so the sticky header is not drawn mid-page.

## Known limitations

- Header bootstrap stops once the tenant has an **active owner key** (the scope said "no keys"): an operator key created for an agent must not lock the local admin page out. Outside `NODE_ENV=development` it is off either way.
- Rate-limit and metric counters live in each process: the API and the MCP server keep separate budgets per tenant.
- `execution_runs` stores status and duration only, not results or error text (Phase 8 adds `result_json`).
- Every run launches a new Chromium (~0.7–1.5 s overhead). The demo login `demo/demo123` is still hardcoded for `authenticated_session` (Phase 9: per-connection encrypted credentials).
- The origin guard covers HTTP(S) requests; WebSocket connections are not intercepted yet (add `routeWebSocket` before Phase 9's real site).
- `GET /metrics` `authFailures` is still a process-wide counter.
- Claude Desktop is documented as unverified; only Claude Code is in the manual check.
- Commit `33ce80f` does not include the lockfile link for `@website-to-agent/config` (added two commits later); install from that single commit needs a non-frozen install.

## Rollback

- Revert the merge: `git revert -m 1 <merge-sha>` (filled in after merge).
- DB: migration `004_version_lifecycle.sql` is forward-only. Reverting the code leaves the new `status` / `approved_at` columns in place and the old code ignores them. **Hazard:** the old code serves the highest version of any workflow whose status is `approved`, so a workflow with v1 live and v2 still *proposed* would serve the unapproved v2 after a revert. Before reverting: approve or reject every pending version (`SELECT workflow_id, version FROM workflow_versions WHERE status = 'proposed'`), or restore the pre-upgrade backup (`docs/runbook.md`).

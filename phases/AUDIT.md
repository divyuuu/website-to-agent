# Audit — 2026-12-08

Author: divyuuu
Scope: `main` at `7ff6587` (after PR #11, guided admin wizard). Audited from a clean, detached worktree on Windows 11, Node v22.16.0, pnpm 10.0.0. Read and run only; no product code changed.

Phase files claim Node v24.18.0 / pnpm 12.8.2. This machine runs Node 22.16 / pnpm 10.0 (the `packageManager` pin), and everything below passed on that setup. `package.json` has no `engines` field.

Untracked work in the owner's working copy (`packages/discovery/`, `final_phases/`, `AGENTS.md`, `PROJECT_BIBLE.md`) is **not** part of `main` and was not audited as product. Its effect on the working copy is in "Built but broken" item B10.

---

## 1. Built and verified working

| # | Item | Evidence |
|---|------|----------|
| W1 | Install from lockfile | `pnpm install --frozen-lockfile` exit 0 (clean worktree, 285 packages) |
| W2 | Lint | `pnpm lint` exit 0 |
| W3 | Typecheck (strict, NodeNext) | `pnpm typecheck` exit 0 |
| W4 | Test suite | `pnpm test` exit 0 — **20 files, 42 tests**, 25 s. Includes real Chromium runs. |
| W5 | Migrations (idempotent, tracked in `schema_migrations`) | `pnpm db:migrate` exit 0; running it twice is safe (`packages/database/src/index.test.ts`) |
| W6 | Fixture site (login → search → results table) | `pnpm fixture:dev` serves `/`, `POST /login` and `/students` behind a cookie; `server.test.ts` |
| W7 | Inspection CLI (localhost-only, redacts password fields) | `pnpm inspect --url http://localhost:<port>/` returns the login inventory with the password name `[redacted]`; `--url https://example.com` exits 1 |
| W8 | Workflow schema (7 step types, read-only risk only, relative paths, input refs) | `schema.test.ts` (6 tests) |
| W9 | Approval state machine `draft → proposed → approved \| rejected` | `approval.test.ts`; `workflows.test.ts` (direct approve → 409, bad propose → 400, cross-tenant → 404) |
| W10 | Playwright runner (login precondition, fill/click/assert/extract, timeouts) | `runner.test.ts` (4 tests: success, empty result, changed locator, timeout) |
| W11 | `POST /executions` + idempotency key | `executions.test.ts` (same key → same `executionId`, `duplicate:true`) |
| W12 | API keys: `w2a_` + 32 hex, SHA-256 at rest, roles owner > operator > viewer, revoke | `keys.test.ts`, `auth/index.test.ts` |
| W13 | MCP server, Streamable HTTP, per-tenant tool list, Zod input bounds | `server.test.ts` (real SDK `Client`). Live run against dev servers: `tools/list → [search_students]`, `tools/call → succeeded, STU-002 rows` in ~7 s. **Only works if API and MCP share one absolute `DATABASE_PATH`; see B3.** |
| W14 | MCP auth: missing, legacy-header, revoked and cross-tenant keys rejected | `server.test.ts`; a 500-character MCP argument is rejected with `-32602` (audit probe) |
| W15 | Kill switch via the **API** (disabled workflow → 409, disabled connection → 409 `connection_disabled`) | `hardening.test.ts`; audit probe |
| W16 | Metrics `GET /metrics` (by status, p50/p95, per version) | `hardening.test.ts`; seen live in the admin UI |
| W17 | Retention script (deletes old `execution_runs`, keeps `audit_events`) | `retention.test.ts`; `pnpm retention` exit 0 |
| W18 | Secret redaction in errors and logs | `secrets/index.test.ts`, `observability/index.test.ts` |
| W19 | Admin guided wizard `/admin`, desktop 1440 px | Playwright walk-through of all 5 steps plus advanced tools and settings: connect → create → propose → approve → run returns `succeeded` with the STU-001 row in ~1.5 s. No JS errors. Invalid-URL and duplicate-name errors appear inline. |
| W20 | Attribution hygiene | `git grep` for other author, bot or tool names: no hits in code or metadata (only the phase-0 note that records the grep) |

---

## 2. Built but broken or flaky

Every item was reproduced with a throwaway probe (an audit-only Vitest file plus live scripts in a scratch worktree, not committed). Severity: **H** = correctness or security bug that breaks a product promise, **M** = visible defect, **L** = polish.

| # | Sev | What fails | Exact evidence | Likely cause |
|---|-----|-----------|----------------|--------------|
| B1 | **H** | **Execution concurrency slots leak. After 2 rejected requests a tenant gets 429 on every execution until restart.** | 4× `POST /executions {workflowId:"does-not-exist"}` → `404, 404, 429, 429` | `apps/api/src/executions.ts` calls `executionLimiter.begin()` first, then returns early on 400/404/409/duplicate **without** `end()`. Only the `connection_disabled` path and the run path release the slot. |
| B2 | **H** | **Kill switch does not cover MCP for disabled connections.** | After `POST /connections/:id/disable`, the API returns `409 connection_disabled` but MCP `tools/list` still includes `search_students` and `tools/call` returns `succeeded`. | `tool-registry` `listApprovedTools` and `resolveTool` never check `website_connections.status`. |
| B3 | **H** | **Documented dev setup cannot do the end-to-end flow.** A key created in the admin UI or API gets `401 unauthorized` from MCP. | `pnpm dev` + `pnpm mcp:dev` create `apps/api/data/app.db` **and** `apps/mcp-server/data/app.db`; `pnpm db:migrate` uses `./data/app.db`. Three different DBs. | `DATABASE_PATH` defaults to the relative `./data/app.db`, resolved against each package's cwd (`pnpm --filter … dev`). Nothing loads `.env`, so README step `cp .env.example .env` does nothing. |
| B4 | **H** | **Header bootstrap grants owner of *any* tenant.** | `GET /mcp-keys` with only `x-tenant-id: tenant_a` → `200` and lists tenant_a's keys. | `ALLOW_HEADER_AUTH` defaults to on when unset. `resolveAuth` trusts `x-tenant-id` as owner and auto-creates the tenant. The API binds `0.0.0.0`. Fine on localhost, unsafe on any network or deployment. |
| B5 | **H** | **MCP tool calls are not audited.** | `audit_events` rows with `execution.run`: before = 2, after an MCP call = 2. | `apps/mcp-server/src/server.ts` writes `execution_runs` but no audit event. Phase 5 promises every execution is audited. |
| B6 | M | **No new version after approval.** Fixing an approved workflow means a new stable name, which breaks the MCP tool name. | `POST /workflows/:id/propose` (v2) on an approved workflow → `409 "cannot propose from approved"` | Status lives on `workflows`, not on `workflow_versions`; `approved: []` has no transitions. `approved_by` is never written. Disabled workflows can never be re-enabled. Contradicts Phase 4 exit criterion 3. |
| B7 | M | **Viewer keys can run tools over MCP**, while the API requires operator to execute. | Viewer-key `tools/call` → `succeeded` | MCP auth uses `resolveKey` only and ignores role. |
| B8 | M | **Extracted results are mislabeled.** The result says `fields: [subject, score, test_date]`, but rows are `[ID, Name, "Math:92, Science:88"]`. | `POST /executions` STU-001 → `{"fields":["subject","score","test_date"],"rows":[["STU-001","Aarav Sharma","Math:92, Science:88"]]}` | `extract` dumps every `<td>` of the first table and never maps `fields` to columns. Agents get unlabeled data. |
| B9 | M | **Admin wizard is clipped at 390 px.** Body text, both primary buttons ("Connect webs…", "Run workflow -") and the result table are cut off on every step; the "SETUP PROGRESS" label is clipped on the left. | Screenshots `mobile-1-connect`, `mobile-4-review` and `mobile-5b-result` (audit run) | The wizard shell uses `overflow:hidden`, and on mobile the horizontally scrolling stepper (`min-width:124px` items) widens the grid track. A page-level overflow check misses it because the clipping is internal. |
| B10 | M | **Owner's working copy does not install or typecheck.** | `pnpm install --frozen-lockfile` → `ERR_PNPM_OUTDATED_LOCKFILE` (packages/discovery); `tsc` → 10+ errors (`TS7005` implicit any, `zod` not resolvable) | Untracked `packages/discovery` sits inside the `packages/*` workspace glob. It depends on a missing `@website-to-agent/shop-fixture`, and 5 of its 8 exported modules do not exist. |
| B11 | M | `infra/compose.yaml` cannot build. | No `Dockerfile` exists, and `build: ../..` points **outside** the repo. | Placeholder from Phase 0, never finished. |
| B12 | L | Non-string execution input returns HTTP 200 with a raw Playwright message. | `inputs:{student_id:123}` → `200 failed "locator.fill: value: expected string, got number"` | `/executions` body is cast, not Zod-parsed. The MCP path also returns unredacted runner errors. |
| B13 | L | "Existing workflows" table in `/admin` stays stale ("No workflows yet") after the wizard creates and approves one. | Admin advanced tools after a successful run | `loadWorkflows()` runs only on page load. |
| B14 | L | The wizard cannot reuse an existing workflow. Re-running the demo on the same tenant fails at step 2 with `stableName already exists`. | Second walk-through on the same tenant | No "pick existing workflow" path. |
| B15 | L | Weak test: the rate-limit test accepts `[409, 200]` for the first call. It passes only because the 409 path leaks a slot (B1). | `apps/api/src/hardening.test.ts` | Test written around the bug. |

Flakiness: one full-suite run plus four targeted probe runs showed no intermittent failures. That isn't enough to rule flakiness out; the CI history will show more. Browser tests take 2–9 s each and launch a new Chromium per run.

---

## 3. Claimed but missing

| Claim (file) | Reality |
|---|---|
| Phase 3 scope: `apps/worker`, states `queued, needs_approval, cancelled` | No worker app. Runs are synchronous in the request; only `running, succeeded, failed, timed_out, blocked_for_auth` exist. (Phase 3 notes the deferral.) |
| Phase 3: "Failed run returns bounded error + **redacted trace reference**" | No traces or trace references are produced. |
| Phase 4 exit 3: "Changing workflow creates new version; old tool behavior unchanged until republication" | Impossible after approval (B6). The registry test seeds v2 rows straight into the DB. |
| Phase 4: "Manual test with 1 compatible MCP client (e.g. inspector or Claude Desktop)" | Only SDK `Client` tests exist. No recorded Claude Desktop / Claude Code config, and MCP has no stdio bridge or docs for those clients. |
| Phase 5: "`packages/secrets`: abstraction over env + local **encrypted file**" | Redaction only. No secret store or encryption. The fixture login `demo/demo123` is hardcoded in the runner for every site. |
| Phase 5: "platform user session", role `admin`, `tenant_memberships` | No sessions, no `admin` role. The `tenant_memberships` table is created but never used. |
| Phase 5: "audit … workflow publish, credential change, permission change" | `propose` and `reject` are not audited; MCP executions are not audited (B5). |
| Phase 6 exit 1: "security (SSRF, redirect, prompt-injection text, oversized input, unauthenticated call)" | No SSRF, redirect or prompt-injection tests. The runner has no request or redirect guard; only `navigate` targets are checked. |
| Phase 6 scope: "circuit breaker", "per-tenant quotas" | Not implemented. Only the per-minute and concurrency limiter exists. |
| Phase 6: "Kill switch: disable connection or single tool immediately" | Works on the API only, not on MCP (B2). |
| Phase 6 human checkpoint: "Final merge to `main` = pilot tag `v0.1.0`" | Tag `v0.1.0` exists on `95d5015` (the Phase 6 merge), but it was cut with bugs B1, B2 and B4 present. |
| README: "`cp .env.example .env`" | `.env` is never loaded (B3). |
| All phase files: "PR: TBD (link after merge)" | PRs #1–#11 exist and are merged; links were never filled in. |

---

## 4. Not built yet (needed for a complete, demo-ready product)

1. **One-command local stack**: shared DB path, `.env` loading, a seeded demo tenant, and an owner-key bootstrap that does not rely on the header.
2. **Read APIs the UI needs**: list connections, list executions with stored results and errors, execution detail, workflow detail with version definitions, and an audit-event list. Today only `GET /workflows`, `GET /workflows/:id` (version numbers only) and `GET /executions/:id` (status and duration only) exist.
3. **Web dashboard** (Phase 8): workflows and versions, execution history, keys and roles, audit log, "connect your agent" page.
4. **Inspection from the product**: inspection is CLI-only; there's no API route, so the "inspect a site" step can't be reached from the UI.
5. **Connect-your-agent path**: tested config for Claude Desktop / Claude Code against the Streamable HTTP endpoint with the `x-mcp-key` header.
6. **AI-assisted drafting** (planned).
7. **One real public site**: needs an https + per-connection allowlist, SSRF/DNS/redirect guards, and encrypted per-connection credentials instead of hardcoded demo login.
8. **Packaging**: Dockerfile, a working compose file, a deploy guide, a README with screenshots.
9. **CI**: none exists (`.github/` is absent). Added in this audit PR.
10. **E2E and UI test harness**: no `@playwright/test`, no axe, no component tests. Browser coverage today is runner-level only.

---

## 5. Test coverage gaps

| Area | Has | Missing |
|---|---|---|
| `packages/config` | — | No tests at all (invalid port, defaults) |
| `packages/contracts` | 2 schema tests | Barely used by apps; drift from real statuses (`disabled` is missing, `degraded` is unused) |
| `packages/database` | migrate idempotency, retention | Migration on a pre-existing DB, `countByTenant` allowlist rejection |
| `packages/auth` | hash, role rank, resolve, revoke | `ALLOW_HEADER_AUTH=false` path, malformed keys |
| `packages/secrets` | 2 redaction tests | Cookie and `Authorization` variants, 500-character truncation |
| `packages/rate-limit` | 3 unit tests | Concurrency release on every route exit path (B1) |
| `packages/workflow-engine` | schema 6, approval 3, runner 4 | `select` / `waitFor` without locator, field mapping (B8), redirect off-origin, non-string input |
| `packages/tool-registry` | 3 | Disabled-connection filter (B2), definitions with optional inputs |
| `packages/inspection` | 2 (repeatable, blocked origin) | Redaction of other sensitive fields |
| `apps/api` | 1 large scenario test per route file | Per-route matrix (success / 400 / 401 / 403 / 404 / 409 / cross-tenant) for each route; propose with bad version; reject flow; disable then propose; limiter release |
| `apps/mcp-server` | 2 (happy path, auth negatives) | Viewer role (B7), disabled connection (B2), audit row (B5), rate-limit response, failing-workflow error redaction |
| UI `/admin` | 1 test: HTML served + `/` redirect | **No browser tests.** No mobile check, no axe, no console-error check. B9 and B13 went unnoticed. |
| E2E | — | No `test:e2e` script, no Playwright test runner, no CI |

---

## 6. Risks and tech debt

**Security**
- B4: header owner bootstrap is on by default. This must be off by default before any deployment, and it needs a safe owner-key bootstrap CLI.
- B2 / B5 / B7: the MCP path skips three controls that the API enforces (connection kill switch, audit, role). Root cause: two separate execution code paths (`apps/api/src/executions.ts` and `apps/mcp-server/src/server.ts`). **Fix: one shared execution service** used by both.
- Runner has no request interception. A click or server redirect can leave the allowed origin; only `navigate` steps are validated. This matters for Phase 10 (real sites).
- Hardcoded fixture credentials (`demo/demo123`) are applied to any site with the `authenticated_session` precondition.
- Request bodies are cast (`req.body as {...}`), not Zod-parsed, in all API routes except workflow definitions.
- Admin UI stores the API key in `localStorage`. Acceptable locally; revisit for the dashboard.

**Multi-tenant isolation**
- Queries are tenant-scoped everywhere checked (workflows, connections, executions, keys, metrics). Cross-tenant tests pass.
- `GET /metrics` `authFailures` is a global process counter, exposed to every tenant (small information leak).
- Rate-limit and metric counters live in process memory, so API and MCP keep separate budgets (documented limitation).

**Error handling**
- `{ ok, error }` shape is consistent. The global error handler redacts messages.
- MCP returns raw runner errors (not passed through `redactError`).
- Executions run synchronously inside the HTTP request (up to `EXEC_TIMEOUT_MS`), with a new Chromium launch per run (~1–5 s overhead).

**DX**
- Three DB files by default (B3). No `.env` loading. No `engines`. Node `ExperimentalWarning` for `node:sqlite` on every command.
- `isMain` checks rely on `argv[1]` suffixes. The fixture's `endsWith("server.ts")` would match any `server.ts` entrypoint.
- Tests leave temp DBs in the OS temp dir (not cleaned up).
- `/admin` is a 1,100-line HTML string inside a `.ts` file: no type-checking, linting or component tests of the UI code.
- Phase files have stale "PR: TBD" fields and environment versions that differ from the real toolchain.

---

## 7. Phase status changes made by this audit

| Phase | Was | Now | Why |
|---|---|---|---|
| 0 | DONE | DONE (audit note) | Exit criteria hold on a clean clone. `compose.yaml` is broken (B11) and goes to Phase 7/11. |
| 1 | DONE | DONE | Verified (W6, W7). |
| 2 | DONE | DONE (audit note) | Verified (W8, W9). The versioning gap is tracked under Phase 4. |
| 3 | DONE | DONE (audit note) | Verified (W10, W11). Extraction mislabels fields (B8). Worker and trace refs were deferred. |
| 4 | DONE | **IN_PROGRESS** | Exit 3 fails (B6). The documented dev setup cannot list or call tools with a key from the API (B3). |
| 5 | DONE | **IN_PROGRESS** | MCP executions not audited (B5), viewer can execute via MCP (B7), header bootstrap is owner-of-any-tenant by default (B4), encrypted secret store missing. |
| 6 | DONE | **IN_PROGRESS** | Kill switch bypass on MCP (B2), limiter leak (B1), security tests in exit criterion 1 missing. |

All IN_PROGRESS items are scheduled in `phases/phase-7-fix-and-stabilize.md`.

## 8. Reproduce this audit

```sh
git worktree add --detach ../w2a-audit main && cd ../w2a-audit
pnpm install --frozen-lockfile && pnpm lint && pnpm typecheck && pnpm test && pnpm db:migrate
# live stack on spare ports with ONE shared DB (works around B3):
DATABASE_PATH=$PWD/data/live.db API_PORT=3100 MCP_PORT=3101 FIXTURE_PORT=4200 pnpm fixture:dev &
DATABASE_PATH=$PWD/data/live.db API_PORT=3100 pnpm dev &
DATABASE_PATH=$PWD/data/live.db MCP_PORT=3101 pnpm mcp:dev &
```

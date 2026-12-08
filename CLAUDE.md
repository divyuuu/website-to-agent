# CLAUDE.md — Website-to-Agent MCP Bridge

Sole author: **divyuuu**. Read `phases/00-overview.md` and `phases/AUDIT.md` before any task.

## Product

Website-to-Agent turns an existing website into a few reliable, permission-aware tools that AI agents call through MCP, without rebuilding the site. Flow: inspect a site with Playwright → define a declarative workflow (e.g. login → search → read results table) → a human approves a pinned version → it's exposed as an MCP tool per tenant, with role-based API keys, audit log, rate limits and redaction. Goal: few features, all working perfectly, demo-ready.

## Architecture

```
MCP client ──x-mcp-key──> apps/mcp-server (Fastify + MCP SDK, POST /mcp, :3001)
Browser/curl ─x-mcp-key─> apps/api        (Fastify REST + /admin UI, :3000)
                               │ both use
   packages/auth (keys, roles)   packages/rate-limit   packages/observability
   packages/tool-registry (approved workflow → MCP tool)
   packages/workflow-engine (Zod schema, approval state machine, Playwright runner)
   packages/database (node:sqlite, migrations/*.sql, one file at DATABASE_PATH)
   packages/secrets (redaction)  packages/config (env)  packages/contracts (shared Zod)
   packages/inspection (Playwright page inventory CLI)
   packages/test-fixtures/site (demo school site, :4100, login demo/demo123)
```

Apps depend on packages, never the reverse. Import packages through their entrypoints (`@website-to-agent/<pkg>` or a declared `exports` subpath).

## Commands (pnpm 10, Node ≥ 22.13)

| Task | Command |
|---|---|
| Install | `pnpm install --frozen-lockfile` |
| Browsers (once) | `pnpm --filter @website-to-agent/workflow-engine exec playwright install chromium` |
| Migrate | `pnpm db:migrate` |
| Fixture site | `pnpm fixture:dev` (port `FIXTURE_PORT`, default 4100) |
| API + `/admin` | `pnpm dev` (port `API_PORT`, default 3000) |
| MCP server | `pnpm mcp:dev` (port `MCP_PORT`, default 3001) |
| Lint / types | `pnpm lint` · `pnpm typecheck` |
| Unit + integration | `pnpm test` (Vitest; includes real Chromium runs) |
| One test file | `pnpm vitest run path/to/file.test.ts` |
| E2E | `pnpm test:e2e`: **not yet present**, added in Phase 7 (P7-11) |
| Build | none yet (apps run via `tsx`); the web build arrives in Phase 8 |
| Inspect a page | `pnpm inspect --url http://localhost:4100/` |

**Known trap (AUDIT B3, fix in Phase 7):** a relative `DATABASE_PATH` resolves per package cwd, so API and MCP use different DB files. Until fixed, export one absolute `DATABASE_PATH` before `pnpm dev` / `pnpm mcp:dev`. `.env` isn't auto-loaded yet.

Ports 3000/4100 may already be used by the owner's own running servers. Check before starting, and use spare ports (e.g. 3100/3101/4200) for your own runs. Never write test data into the owner's running DB.

## Conventions

- TypeScript strict, NodeNext ESM: relative imports end in `.js`. No `any`, no unchecked casts of request data.
- **Zod at every boundary**: HTTP body, params and query, MCP args, workflow definitions, env, LLM output, extracted page data.
- **Tenant-scoped queries only**: every SQL statement on tenant data has `WHERE tenant_id = ?`, with `tenantId` taken from the authenticated context (`resolveAuth`), never from the body or args. Parameterized SQL only. Allowlist any dynamic identifiers.
- Roles `owner > operator > viewer` via `canPerform`. Approve, disable and key management are owner-only. Execution needs operator.
- Errors: responses are `{ ok: false, error }` with correct status codes (400/401/403/404/409/429). Pass messages through `redactText` or `redactError`. No silent catches. Don't leak stack traces or internals.
- Logs: structured JSON via `logEvent` (`@website-to-agent/observability`). Never log secrets, keys, cookies, passwords or PII.
- Secrets live only in env or `.env` (git-ignored). Keep `.env.example` updated with placeholders. API keys are stored as SHA-256 hashes; the plaintext is shown once.
- Workflows are read-only and declarative: `draft → proposed → approved | rejected`. Approved versions are immutable; changes ship as a new version. Disabled resources fail closed and disappear from MCP.
- Migrations: new numbered file `packages/database/migrations/NNN_name.sql`, forward-only, never edit an applied one.
- Files: kebab-case modules, colocated `*.test.ts`, Fastify routes registered via `registerXRoutes(app, db)`, temp DBs in tests via `mkdtempSync`, servers on port 0.
- No new dependencies, public API or DB contract changes, or tooling changes without the owner's explicit approval.

## Definition of Done (any task or phase)

- lint, typecheck and all tests pass locally and in CI; no skipped tests
- every new route, tool and UI component has tests
- the UI was checked with real screenshots at desktop and mobile widths, with no console errors and no accessibility violations of serious or critical severity
- no secrets in code, logs or git; `.env.example` updated
- the phase file and `00-overview.md` are updated with evidence and known limitations
- the PR has a rollback plan and is merged to `main` via PR only

## Git workflow

1. Branch from up-to-date `main`: `feat/phase-N-<name>` or `fix/phase-N-<name>` (`chore/…` for non-phase work).
2. Small, reviewable commits with conventional messages (`feat(api): …`, `fix(mcp): …`).
3. Author every commit as `divyuuu` (`git -c user.name=divyuuu -c user.email=<owner's divyuuu email> commit …`). **No `Co-Authored-By`, no "Generated with" lines, no tool or bot names** in commits, PR titles or PR bodies.
4. Push the branch and open a PR with `gh` (use the `ship` skill). Never push to `main`.
5. CI must be green. **Ask the owner before merging.** After the merge: sync `main`, delete the branch, tag milestones.
6. Only one phase open at a time.

## `phases/` is memory

- `phases/00-overview.md` holds the phase table and current position. Each `phase-N-*.md` holds status, branch, dates, scope, acceptance, evidence, PR and limitations. `AUDIT.md` is the latest audit.
- Update them when a phase **starts** (IN_PROGRESS + branch + date), when **blocked** (BLOCKED_NEED_HUMAN + exactly what is needed), and when it **finishes** (DONE + PR link + test evidence + known limitations). Use the `phase` skill.
- Evidence means commands you actually ran and their real results. Never record a claim you didn't verify.

## Global rules (from `phases/00-overview.md`)

1. Sole developer is `divyuuu`. No other author, bot or tool names in code, docs, LICENSE, package metadata, commits or PRs.
2. Few features, working perfectly. Prefer 2–3 verified read-only tools over many broken ones.
3. Real product, not a demo: every phase ends with tests passing and rollback possible.
4. `phases/` is memory (above).
5. Stop and ask the owner for any manual step: secrets or API keys, logins, installs, approvals, merges. Continue only after explicit confirmation.
6. Never bypass login, MFA, CAPTCHA or bot defenses. Pause for authorized human setup.
7. Every tool execution is pinned to an approved workflow version, tenant-scoped, validated and audited.
8. Blocked on the owner → set the phase to `BLOCKED_NEED_HUMAN`, write down exactly what's needed, and stop.

## Skills

`.claude/skills/`: `verify` (all checks, pass/fail table), `ui-test` (screenshots 1440/390, axe, console), `phase` (start or finish a phase), `ship` (commit, PR, CI, ask before merge).

# Website-to-Agent MCP Bridge — Phases Overview

Author: divyuuu
Status: ACTIVE MEMORY — this folder is the source of truth for project progress.
Database: SQLite (single file, zero setup)
Targets: the local demo site (login + search + results table) and https://quotes.toscrape.com (since Phase 9)
Workflow: branch -> commit -> PR -> merge to `main`. No direct pushes to `main`.

## Global rules (apply to all phases)

1. Sole developer is `divyuuu`. Do not add any other author, bot, or tool names anywhere in code, docs, LICENSE, or package metadata.
2. Few features, but working perfectly. Prefer 2-3 verified read-only tools over many broken ones.
3. Real product, not a demo. Every phase must end with tests passing and rollback possible.
4. `phases/` is memory. After completing any phase, update that phase file status + dates + commit/PR links before starting the next phase.
5. Developer handles frontend to backend to testing. Stop and ask the owner for any manual step (secrets, logins, installs, approvals, merges) and continue only after explicit confirmation.
6. Never bypass login, MFA, CAPTCHA, or bot defenses. Pause for authorized human setup.
7. Every tool execution is pinned to an approved workflow version, tenant-scoped, validated, and audited.

## Phase list

| Phase | Name | Goal | Status |
|-------|------|------|--------|
| 0 | Foundation & Guardrails | Clean repo, TS monorepo, lint/test, SQLite, README/LICENSE as divyuuu | DONE |
| 1 | Fixture Site + Inspection | Local demo site + Playwright inspection JSON | DONE |
| 2 | Workflow Schema + Approval | Declarative schema, validation, approve/reject | DONE |
| 3 | Execution Engine | Run approved read-only workflow + verify outcome | DONE |
| 4 | MCP Server | Expose 1-2 tools via MCP, call from real MCP client | DONE |
| 5 | Auth + Tenant Isolation + Audit | Multi-tenant isolation, credentials, audit log | DONE |
| 6 | Hardening + Pilot Ready | Rate limits, redaction, E2E/regression, runbook | DONE |
| 7 | Fix + Stabilize | Fix every audit defect, green baseline, E2E harness, CI green | DONE |
| 8 | Web Dashboard | `apps/web`: onboarding wizard, workflows, executions, keys, audit, connect-your-agent | DONE |
| 9 | One Real Public Website | https allowlist + SSRF guards + encrypted per-connection credentials, one real read-only site | DONE |
| 10 | AI-Assisted Drafting | LLM turns inspection output into a schema-validated draft, human approval required | DONE |
| 11 | Deploy + Demo | Docker Compose, Lightsail guide, seed data, README media, 60-second demo | BLOCKED_NEED_HUMAN |

## How to update this memory

- Each phase file has `Status: NOT_STARTED | IN_PROGRESS | BLOCKED_NEED_HUMAN | DONE`.
- Only one phase is open at a time (the audit-reopened 4–6 close through Phase 7).
- Use the `phase` skill (`.claude/skills/phase/SKILL.md`) to start or finish a phase.
- When a phase starts: set to IN_PROGRESS + branch name + date.
- When blocked on human: set to BLOCKED_NEED_HUMAN + what is needed from owner.
- When done: set to DONE + PR link + test evidence + known limitations.
- Update this table at the same time.

## Current position

- Phase 0 DONE on branch `chore/phase-0-foundation` (2026-10-29). Evidence: pnpm lint/typecheck/test/db:migrate all exit 0, /health + /ready return ok.
- Phase 1 DONE on branch `feat/phase-1-fixture` (2026-10-30). Evidence: 5 files/7 tests green, live CLI inspection verified with redaction.
- Phase 2 DONE on branch `feat/phase-2-workflow` (2026-10-30). Evidence: 8 files/17 tests green, approval flow + cross-tenant isolation verified.
- Phase 3 DONE on branch `feat/phase-3-execution` (2026-10-30). Evidence: 10 files/22 tests green, verified extraction + idempotency.
- Phase 4 DONE on branch `feat/phase-4-mcp` (2026-10-30). Evidence: 12 files/27 tests green, real MCP Client list+call verified.
- Phase 5 DONE on branch `feat/phase-5-auth` (2026-10-30). Evidence: 15 files/33 tests green, keys/roles/revocation/isolation verified.
- Phase 6 DONE on branch `feat/phase-6-hardening` (2026-10-30). Evidence: 19 files/41 tests green, kill switch + limits + metrics + runbook.
- Pilot ready. Tag `v0.1.0` after merge. See phase-6 file for known limitations.
- After Phase 6: PRs #9–#11 added the `/admin` UI and the guided wizard (no phase file).
- **Audit 2026-12-08** (`phases/AUDIT.md`, branch `chore/audit-and-claude-setup`): lint, typecheck and 42 tests green, but 5 high-severity defects were found (limiter leak, MCP kill-switch bypass, split dev DBs, header owner bootstrap, unaudited MCP calls). Phases 4, 5 and 6 were reopened to IN_PROGRESS. Roadmap Phases 7–11 were added. PR #12 merged (`cf7b860`).
- Phase 7 IN_PROGRESS on `fix/phase-7-stabilize` (2026-12-08).
- Phase 7 BLOCKED_NEED_HUMAN (2026-12-08): code complete, verify PASS (96 Vitest + 12 E2E), fresh-clone flow verified. Waiting on: Claude Code manual check (P7-8), `packages/discovery` decision (P7-13), merge approval. Phases 4–6 close when Phase 7 merges.
- **Phase 7 DONE** (2026-12-28, PR #13): 96 Vitest + 12 E2E tests green, Claude Code called the tool from a fresh clone, `packages/discovery` parked on `wip/discovery`. Phases 4, 5 and 6 are closed with it (evidence in the phase 7 file).
- **Phase 8 DONE** (2026-12-28, PR #14): 184 Vitest + 12 E2E tests green, fresh clone verified, Claude Code connects with the command copied from the dashboard. `/admin` redirects to `/app/`.
- Phase 9 IN_PROGRESS on `feat/phase-9-real-site` (2026-12-28).
- **Phase 9 DONE** (2026-12-29, PR #15): 244 Vitest + 16 E2E tests green. Claude Code called `search_quotes_by_tag` on the live quotes.toscrape.com and got 10 correct quotes. Public websites need an owner's approval, sign-ins are encrypted, and the browser can reach only the approved website.
- Phase 10 IN_PROGRESS on `feat/phase-10-ai-drafting` (2026-12-29).
- **Phase 10 DONE** (2026-12-29, PR #16): 300 Vitest + 18 E2E tests green. AI drafts are checked against the inspected page, marked, and reviewed like any other version. **Open:** one draft with the real model, which needs the owner's `MODEL_API_KEY`.
- Phase 11 IN_PROGRESS on `feat/phase-11-deploy-demo` (2026-12-29).
- **Phase 11 BLOCKED_NEED_HUMAN** (2026-12-29, PR #17): the Docker stack, demo data, backups, guides and README are done: 313 Vitest + 18 E2E tests and 21 checks of the running containers are green. Waiting for the owner: an AWS account and domain for the public demo, and `MODEL_API_KEY` for one real AI draft. Then `v1.0.0`.

## Rollback rule

- All changes go via PR to `main`. Each PR must list: changed files, tests run, how to roll back (revert commit hash).
- SQLite file (`*.db`, `*.sqlite`) is never committed. Only migrations/schema + seed scripts are committed.

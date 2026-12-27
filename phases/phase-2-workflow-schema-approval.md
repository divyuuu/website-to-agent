# Phase 2 — Workflow Schema + Approval

Status: DONE
Branch: feat/phase-2-workflow
PR: #4 https://github.com/divyuuu/website-to-agent/pull/4
Author: divyuuu
Completed: 2026-10-30

## Objective

Strict declarative workflow definition with validation and owner approve/reject. No arbitrary JavaScript.

## Why

This is the safety gate. AI can suggest, owner approves, runtime enforces.

## Scope IN

- `packages/workflow-engine/schema`: step types `navigate, click, fill, select, waitFor, assert, extract` (+ `download` only if needed, restricted)
- `packages/contracts`: shared Zod schemas for workflow, inputs, outputs
- States: `draft -> proposed -> approved | rejected`, versions immutable (`v1, v2...`)
- Risk labels: `read_only` (Phase 2-4 only), `reversible_write` reserved for later
- Admin API: create/propose/approve/reject/list + validation errors
- Tests: accept valid `get_latest_test_results`, reject unknown step, ambiguous locator, unapproved origin

Example tool in scope: `search_students`, `get_latest_test_results` (read-only).

## Scope OUT

- No execution yet (Phase 3), no MCP yet (Phase 4)
- No auto-approval, no auto-repair

## Exit criteria

1. Invalid/unsafe workflows are rejected with clear errors.
2. Approved version cannot be edited in place — new version required.
3. Unit tests cover schema, risk, tenant scoping.

## Human checkpoints

- Approve the exact v1 step types list before coding.
- Review sample workflow YAML/JSON for `get_latest_test_results`.

## Memory update on completion

- Status DONE + test evidence.

## Evidence (2026-10-30)

- `pnpm lint` 0, `pnpm typecheck` 0, `pnpm test` 0 (8 files, 17 tests)
- Schema rejects: unknown step, empty locator, absolute URL, unknown input ref, non-read-only risk
- API flow verified: create -> direct approve 409 -> bad propose 400 -> propose 200 -> approve 200, cross-tenant 404, tenant B list empty
- Tenant scoping via x-tenant-id (temporary until Phase 5 credentials)
- Rollback: revert merge commit of this phase PR

## Audit note (2026-12-08)

Status stays DONE: schema and approval verified (`AUDIT.md` W8, W9). Gaps tracked elsewhere:

- Approval is stored on `workflows`, not per version; `approved_by` is never written; `propose` and `reject` are not audited. You can't propose v2 after approval (AUDIT B6, tracked in Phase 4 / Phase 7).
- PR link: #4 (`feat/phase-2-workflow`).

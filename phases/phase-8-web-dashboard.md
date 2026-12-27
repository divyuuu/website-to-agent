# Phase 8 — Web Dashboard

Status: IN_PROGRESS
Branch: feat/phase-8-web-dashboard
Started: 2026-12-28
PR: —
Approved by owner 2026-12-28: start of phase, the Vite + React stack below, and all remaining decisions for this phase (delegated).
Author: divyuuu

## Goal

A polished, responsive web app that makes the whole product usable and demoable without curl: add a site, inspect it, build and approve a workflow, run it, see history and audit, manage keys, and connect an agent.

## Stack (approved by owner 2026-12-28)

**Recommended: Vite + React + TypeScript + Tailwind CSS + shadcn/ui + TanStack Query + React Router**, built to static files and served by the API at `/app` (`@fastify/static`).

Why not Next.js: the dashboard is a client of an existing Fastify REST API, with no SSR, SEO or server actions needed. Next.js would add a second server runtime, its own routing and build pipeline, and deploy weight. A Vite SPA keeps one backend, one port and one deploy unit. shadcn/ui and Tailwind work the same in Vite.

New dependencies to approve: `react`, `react-dom`, `react-router`, `@tanstack/react-query`, `tailwindcss`, shadcn/ui peers (`@radix-ui/*`, `class-variance-authority`, `clsx`, `tailwind-merge`, `lucide-react`), `vite`, `@vitejs/plugin-react`, `@fastify/static`. For tests: `@testing-library/react`, `@testing-library/user-event`, `jsdom`.

## Scope IN

- `apps/web` with a design system: tokens (color, type, spacing, radius), dark-first theme carried over from the current `/admin` look, shadcn components wrapped in `src/components/ui`.
- Sign-in: paste an API key (owner, operator or viewer). The key is kept in `sessionStorage`, never in `localStorage`. The UI adapts to the role.
- Screens:
  1. **Onboarding wizard**: add site → inspect (new `POST /inspections`, async) → review detected pages, forms and controls → build workflow (form-based step builder plus a JSON view) → propose → approve (owner).
  2. **Workflows**: list with status, versions and approval state; version diff; propose new version; disable and enable.
  3. **Executions**: history with filters, status, duration, stored result, redacted error; run form.
  4. **Keys and roles**: create (secret shown once, copy button), list, revoke.
  5. **Audit log**: paginated, filter by action.
  6. **Connect your agent**: copy-paste configs for Claude Code and Claude Desktop with the tenant's MCP URL; a live "test connection" button.
- Every screen has loading, empty and error states, works at 390 px and 1440 px, and is keyboard accessible.
- Additive API read endpoints: `GET /connections`, `GET /executions` (paged), `GET /executions/:id` (plus result and error), `GET /workflows/:id/versions/:n`, `GET /audit-events` (paged), `POST /inspections`, `GET /inspections/:id`. Stored results need migration `005` (`execution_runs.result_json`, size-capped, redacted).
- `/admin` becomes a redirect to `/app` once the dashboard reaches parity (owner approval before removal).

## Scope OUT

- User accounts, passwords, OAuth, billing, teams UI.
- Real-time streaming (polling is enough).

## Acceptance criteria

1. A new user goes from "add site" to a successful run of an approved workflow entirely in the UI, then copies a working Claude Code config from "Connect your agent".
2. Every component has a Vitest + RTL test covering default, loading, empty and error states.
3. Every flow has a Playwright E2E test. The `ui-test` skill passes for every screen at 1440 px and 390 px: zero console errors, axe serious/critical = 0, no overflow or clipping.
4. New endpoints have integration tests: success, 400, 401, 403, 404 cross-tenant, and pagination bounds.
5. Lighthouse-style sanity on the built app: no layout shift on load, initial JS kept small (target < 250 KB gzip).

## Test plan

- Component: each `ui/` primitive and each screen section in all states.
- API: new read routes plus inspections (fixture site), including tenant isolation.
- E2E: onboarding, workflows (version and approve), executions, keys (create and revoke), audit, connect-agent (copy and test), role-restricted views (viewer can't approve or create keys).

## Human checkpoints

- Approve the stack and dependencies above (or choose Next.js).
- Review design screenshots before the polish pass.
- Approve retiring `/admin`.
- Approve the merge.

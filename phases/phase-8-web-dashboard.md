# Phase 8 — Web Dashboard

Status: DONE
Branch: feat/phase-8-web-dashboard
Started: 2026-12-28
Finished: 2026-12-28
PR: https://github.com/divyuuu/website-to-agent/pull/14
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

- Stack and dependencies: approved 2026-12-28.
- Design screenshots, retiring `/admin`, merge: decision delegated by the owner on 2026-12-28.

## Decisions made under that delegation

- `/admin` is retired: `/` and `/admin` redirect to `/app/`. The removal is its own commit (`8a9c35c`), so it can be reverted alone.
- Small companion packages that were not on the approved list: `@tailwindcss/vite` (Tailwind's Vite plugin), `@types/react`, `@types/react-dom` (types), `@testing-library/dom` (peer of the React package).
- `react-router` stays on 7 and `jsdom` on 26: the newer majors need a newer Node than the 22.13 this repo supports.
- `pnpm dev:all` builds the dashboard first, so the documented quick start cannot serve a missing or old build.

## Evidence (2026-12-28, final code)

| Gate | Result | Notes |
|------|--------|-------|
| Install (`--frozen-lockfile`, fresh clone) | PASS | |
| Lint, typecheck (root + web) | PASS | |
| Vitest | PASS | 184 tests, none skipped (API 35, web components and forms included) |
| Migrations twice on a temp DB | PASS | `005_dashboard.sql` applied once |
| Build | PASS | 530 KB JS, 160 KB gzip (budget 250 KB); CSS 5.7 KB gzip |
| E2E | PASS | 12 tests: 6 flows at 1440 px and 390 px, axe serious/critical 0, 0 console errors, no clipping |
| Layout shift | PASS | 0.0000 on workflows, runs, audit, keys and connect |

- **Acceptance 1**: from a fresh clone of the pushed branch, the README steps were followed with `keys:create-owner` and `pnpm dev:all` on spare ports. A browser went from sign-in to add site, inspect `/students`, review, approve and run (`STU-001`, Aarav Sharma), then created an agent key. The command copied from the page was run as is: `claude mcp list` reported `Connected`.
- **Acceptance 2**: screen tests cover loading, empty, error (with retry) and data states, plus roles, forms and the step builder (`apps/web/src/screens/screens.test.tsx`, `apps/web/src/lib/definition.test.ts`).
- **Acceptance 3**: `e2e/dashboard.spec.ts`. Screenshots at both widths were reviewed by eye.
- **Acceptance 4**: `apps/api/src/dashboard.test.ts` (success, 400, 401, 403, 404 cross-tenant, paging bounds).
- **Acceptance 5**: build size and layout shift above.

### Found and fixed during this phase

- **Auth compared the raw URL** while the router matches the decoded one, so `/%6dcp-keys` skipped the key check. It never returned data (the handler crashed with a 500 that showed an internal message). Every matched route now needs a key unless it is on a short public list, and 500 answers say only "internal error".
- **Phone layout**: a long command made the Connect page wider than the screen. Fixed, and the clipping check now looks at command boxes too.
- **Retention** ignored the new inspections, and its test only ran a copy of the SQL. Both now use one tested function.
- **First CI run failed** and found two bugs that local runs missed. The review and comparison cards shared a React key when version 2 was pending. And CI's `NODE_ENV=test` made Vite ship React's development build (785 KB instead of 530 KB). The keys are unique now, the build always uses production mode, and any `console.error` fails the component tests (4 failed before the fix).
- **Some new tests** accepted any error text (`toMatchObject` with a regex checks nothing). They now use `expect.stringMatching`.

## Known limitations

- Signing in to a website still uses the demo login (Phase 9 adds credentials per website).
- Drafted steps are rule-based. They fit a search form with a results table; other pages need editing (Phase 10 adds AI drafts).
- Stored results are redacted by pattern and limited to 64 KB per run. They can still contain personal data shown on the website, until `pnpm retention` deletes them.
- The dashboard keeps the API key in `sessionStorage`, so a script running on the page could read it. A strict content security policy blocks scripts from elsewhere.
- Claude Desktop is still not verified.
- Lists refresh when opened or reloaded; there is no live streaming.

## Rollback

- Revert the merge commit of the PR: `git revert -m 1 eeecae07704dc01b43966e3d2724bdb6405df8be`. This also brings `/admin` back.
- DB: migration `005_dashboard.sql` only adds two nullable columns and one table. The earlier code ignores them, so no database step is needed.

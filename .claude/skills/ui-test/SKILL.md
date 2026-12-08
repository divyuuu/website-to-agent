---
name: ui-test
description: Verify a UI change end to end. Runs component tests, then the Playwright E2E flow, captures screenshots at desktop (1440px) and mobile (390px), runs an axe accessibility scan, collects console errors, and reviews the screenshots for layout, overflow, clipping, alignment and contrast problems. Use for any change to apps/web, the /admin page, or any user-facing screen, and before finishing a UI phase.
---

# ui-test

## Prerequisites

- Component tests: `apps/web` with Vitest + React Testing Library (Phase 8). For the legacy `/admin` page there are no component tests; say so in the report.
- E2E: `pnpm test:e2e` (`@playwright/test` + `@axe-core/playwright`, added in Phase 7 P7-11). If it's missing, report `NOT CONFIGURED` and stop. The UI can't be declared done without it.
- Never test against the owner's running servers or DB. Start your own stack on spare ports with one absolute DB path in a temp dir:
  ```sh
  export DATABASE_PATH="$(mktemp -d)/ui.db" API_PORT=3100 MCP_PORT=3101 FIXTURE_PORT=4200
  pnpm fixture:dev & pnpm dev & pnpm mcp:dev &
  ```
  (Playwright `webServer` config does this automatically once P7-11 lands.) Stop only the processes you started.

## Steps

1. **Component tests**: `pnpm --filter ./apps/web test` (or the specific test files for the changed components). Every changed component needs default, loading, empty and error state tests. Missing ones are a FAIL.
2. **E2E flows**: `pnpm test:e2e` (both projects: `desktop` 1440×900, `mobile` 390×844). Every user flow the change touches must have a spec.
3. **Screenshots**: for every screen and state the change touches (including empty, error and loading), save full-page screenshots for both widths to `test-results/ui/<screen>-<state>-<width>.png` (git-ignored).
4. **Accessibility**: run `AxeBuilder` on each screen and state. Any `serious` or `critical` violation is a FAIL. List `moderate` ones as warnings.
5. **Console and network**: fail on any `console.error`, `pageerror`, or unexpected 5xx. Expected 4xx in error-state tests must be asserted explicitly in the spec.
6. **Visual review**: open each screenshot with the Read tool and check:
   - horizontal overflow or **clipped content inside containers** (check the right edge on mobile; `overflow:hidden` hides overflow from page-level checks),
   - truncated buttons or labels, overlapping elements, sticky headers covering content,
   - alignment and spacing consistent with the design tokens, readable type size (≥ 14px body on mobile),
   - contrast of muted text on dark backgrounds, visible focus states,
   - loading, empty and error states look intentional, not like broken pages.
   Also check with a script: `el.scrollWidth > el.clientWidth` for the main layout containers at 390px.
7. **Report**:

   ```
   | Check | Desktop 1440 | Mobile 390 | Notes |
   | Component tests | PASS (n) | – | |
   | E2E specs | PASS | PASS | |
   | axe serious/critical | 0 | 0 | |
   | Console errors | 0 | 0 | |
   | Visual review | OK | 1 issue | step 4 button clipped |
   Overall: PASS | FAIL
   ```
   List screenshot paths so they can go into the PR body.

## Rules

- A UI change is not done until every row passes at both widths.
- Don't hide a visual problem by changing the viewport, the screenshot area or the assertion. Fix the layout.

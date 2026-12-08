---
name: verify
description: Run every quality gate for this repo (lint, typecheck, unit tests, API integration tests, MCP tests, E2E tests) and report a pass/fail table. Use before finishing any task or phase, before the ship skill, and whenever asked to "verify", "check everything", or "make sure it's green". Never declares success when any gate fails or is missing.
---

# verify

Run all gates from the repo root, record real results, report a table. Do not fix anything inside this skill unless the user asked for fixes. Report first.

## Steps

1. **Preflight**
   - `git status --short`: note untracked or modified files. Untracked workspace packages can break install.
   - `node -v` (must be ≥ 22.13) and `pnpm -v`.
   - Make sure test ports aren't stolen: tests use port 0 and temp DBs, so no servers are needed. Do **not** stop servers you didn't start.

2. **Install**: `pnpm install --frozen-lockfile`. If the lockfile is outdated, stop and report it. Don't run a plain `pnpm install` to "fix" it unless the task is a dependency change the owner approved.

3. **Run each gate separately** and capture exit code, duration, and the failing output (last ~40 lines):

   | Gate | Command |
   |---|---|
   | Lint | `pnpm lint` |
   | Typecheck | `pnpm typecheck` |
   | Unit (packages) | `pnpm vitest run packages` |
   | API integration | `pnpm vitest run apps/api` |
   | MCP contract | `pnpm vitest run apps/mcp-server` |
   | Web components (if `apps/web` exists) | `pnpm --filter ./apps/web test` |
   | E2E | `pnpm test:e2e`, only if the script exists in root `package.json` |
   | Build (if a root `build` script exists) | `pnpm build` |
   | Migrations (if `packages/database/migrations` changed vs `main`) | `DATABASE_PATH=<tmpdir>/verify.db pnpm db:migrate`, run twice (must be idempotent) |

   Chromium missing → `pnpm --filter @website-to-agent/workflow-engine exec playwright install chromium`, then rerun.

4. **Check for skipped or weakened tests**: `git diff main -- '*.test.ts' '*.spec.ts'`, and search for `.skip(`, `.only(`, `it.todo`, `xit(`, `test.fixme`. Any hit is a FAIL unless the owner approved it.

5. **Secrets check on the diff**: `git diff main | grep -nE "w2a_[a-f0-9]{32}|sk-[A-Za-z0-9]|BEGIN (RSA|EC|OPENSSH) PRIVATE|password\s*[:=]\s*['\"][^'\"]{4,}"`. Ignore the known fixture `demo123`. Any other hit is a FAIL.

6. **Report** exactly this shape:

   ```
   | Gate | Result | Time | Notes |
   |------|--------|------|-------|
   | Lint | PASS | 6s | |
   | E2E  | NOT CONFIGURED | – | no test:e2e script (counts as a gap) |
   ...
   Overall: PASS | FAIL
   ```

   - Results: `PASS`, `FAIL`, `NOT CONFIGURED`, `SKIPPED (reason)`.
   - Overall is **PASS only if every configured gate passes and none were skipped**. For each `NOT CONFIGURED` row that the Definition of Done requires (E2E for UI work), say it's a gap that blocks Done.
   - For each FAIL, give the exact error and a one-line likely cause.

## Rules

- Never say "all green", "done" or "passing" unless the table shows it.
- Never skip, delete or loosen a test, raise a timeout, or add retries to get green. Fix the cause or report it.
- Record the table in the phase file's Evidence section when it's used to finish a phase.

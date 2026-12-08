---
name: phase
description: Start or finish a project phase and keep phases/ memory accurate. Use when the user says to start, begin, open, finish, close, complete or block a phase (e.g. "start phase 7", "finish phase 8"), or when a phase becomes blocked on the owner. Creates the branch, updates the phase file (status, branch, dates, scope, acceptance criteria, evidence, PR link, limitations) and the table in phases/00-overview.md.
---

# phase

Arguments: `start <N>`, `finish <N>`, or `block <N> "<what is needed>"`.

## start <N>

1. Preconditions, each checked, and stop if any fails:
   - The owner explicitly approved starting phase N (in this conversation or recorded in the phase file).
   - No other phase is `IN_PROGRESS` in `phases/00-overview.md`, except the audit-reopened 4–6 that Phase 7 closes. Never have two phases open.
   - `git status` is clean apart from known untracked owner files. `git switch main && git pull --ff-only`.
2. Read `phases/phase-N-*.md` fully, plus `AUDIT.md` items it references.
3. Create the branch: `git switch -c feat/phase-N-<short-name>` (use `fix/` for fix phases). The name must match the `Branch:` line in the phase file; update that line if it differs.
4. Edit the phase file header:
   ```
   Status: IN_PROGRESS
   Branch: <branch>
   Started: <YYYY-MM-DD>
   PR: —
   ```
   Keep the Goal, Scope, Acceptance criteria and Test plan sections. Correct them only with owner approval, and note the change.
5. Update the row for N in `00-overview.md` to `IN_PROGRESS` and add a "Current position" line: `- Phase N IN_PROGRESS on <branch> (<date>).`
6. Commit both files: `docs(phases): start phase N`.

## block <N> "<need>"

1. Set `Status: BLOCKED_NEED_HUMAN`, and add a `## Blocked (<date>)` section saying **exactly** what the owner must do (command, secret name, approval question), and what's done so far.
2. Update the overview row. Commit. Then stop working and tell the owner.

## finish <N>

1. Run the `verify` skill. If the phase touched UI, also run `ui-test`. If any gate fails or is not configured but required, **do not finish**: report and fix.
2. Check every acceptance criterion in the phase file one by one. Each needs evidence (a test name, command output or screenshot). An unmet criterion means it isn't finished. Report it as a gap or block.
3. Update the phase file:
   ```
   Status: DONE
   Completed: <YYYY-MM-DD>
   PR: #<n> <url>   (fill in after ship opens it, and again after merge)
   ```
   and add:
   - `## Evidence (<date>)`: the verify table, ui-test table, test counts, manual checks with results.
   - `## Known limitations`: honest list.
   - `## Rollback`: `git revert -m 1 <merge-sha>`, plus any migration note (forward-only migrations: say what reverting the code leaves in the DB).
4. Update `00-overview.md`: table row `DONE`, a "Current position" line with branch, date, test counts and PR. If audit-reopened phases (4–6) were closed by this phase, set them to DONE too, with a one-line evidence pointer.
5. Commit: `docs(phases): finish phase N`. Then hand off to the `ship` skill.

## Rules

- Evidence only from commands actually run in this session. Never copy old numbers forward.
- Dates are absolute (`2026-12-08`), never "today" or "yesterday".
- No author, bot or tool names other than divyuuu in any phase file.

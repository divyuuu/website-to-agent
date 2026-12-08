---
name: ship
description: Commit the current phase or chore branch, push it, open a GitHub PR with gh (changed files, tests run with results, screenshots for UI changes, rollback steps), wait for CI to go green, then ASK the owner before merging. After the owner approves, merge, sync main, and tag milestones. Use when work on a branch is verified and ready for review, or when the user says "ship", "open a PR", or "merge".
---

# ship

## Preconditions (stop if any fails)

- Current branch is not `main`.
- `verify` was run on the final code in this session and its table shows Overall PASS. UI changes also need a passing `ui-test`.
- The phase file and `00-overview.md` are updated (the `phase finish` step) for phase branches.

## 1. Commit

- `git status`. Stage **explicit paths only** (`git add <paths>`), never `git add -A`. Never stage `*.db`, `*.sqlite`, `.env*` (except `.env.example`), `test-results/`, `playwright-report/`, traces, downloads, or the owner's untracked WIP.
- Commit as divyuuu with a conventional message and **no trailers**:
  ```sh
  git -c user.name=divyuuu -c user.email=<divyuuu email used in git log> commit -m "fix(api): release execution slot on every exit path"
  ```
  No `Co-Authored-By`, no "Generated with …", no tool or bot names. Check with `git log -1 --format=%B`.

## 2. Push and open the PR

```sh
git push -u origin <branch>
gh pr create --base main --head <branch> --title "<type>(<scope>): <summary>" --body-file <tmp>/pr.md
```

PR body (`pr.md`) template, with no attribution footer:

```markdown
## What and why
<2–5 bullets; link the phase file and AUDIT items closed>

## Changed files
<output of: git diff --stat main...HEAD>

## Tests run
| Gate | Result |
|---|---|
<verify table, copied from the actual run>

## Screenshots (UI changes)
<desktop 1440 and mobile 390 images, attached via gh or links to the CI artifact>

## Security and compatibility
<tenant scoping, auth, redaction, migrations, API contract changes>

## Rollback
- Revert the merge: `git revert -m 1 <merge-sha>` (filled in after merge)
- DB: <migration notes, or "no schema change">
```

## 3. Wait for CI

- `gh pr checks <pr> --watch --interval 30`. If anything fails: read the logs (`gh run view <run-id> --log-failed`), fix on the branch, re-run `verify`, push, and watch again. Never disable or skip a check.

## 4. Ask before merging

- Post the PR URL, the CI result and the verify table to the owner, then **ask: "CI is green. OK to merge PR #<n>?"** Do not merge without an explicit yes in the conversation.

## 5. After an explicit yes

```sh
gh pr merge <pr> --merge --delete-branch
git switch main && git pull --ff-only
```

- Fill in the merge SHA in the phase file's Rollback section and the PR link everywhere (commit on a small `chore/phase-N-links` branch via PR, or include it before merging if the owner prefers).
- Milestones (end of a roadmap phase, or `v1.0.0` after Phase 11): `git tag -a v0.<N>.0 -m "Phase N: <name>" && git push origin v0.<N>.0`, but only if the owner agreed to tagging.
- Report: merged SHA, tag (if any), and the next phase (don't start it without approval).

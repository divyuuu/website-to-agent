# Phase 11 — Deploy + Demo

Status: BLOCKED_NEED_HUMAN (everything that needs no AWS account is done; see "Waiting for the owner")
Branch: feat/phase-11-deploy-demo
Started: 2026-12-29
PR: https://github.com/divyuuu/website-to-agent/pull/17
Approved by owner 2026-12-28: all decisions for this phase and the merge (delegated).
Author: divyuuu

## Goal

Anyone can run the full stack with one command, a public demo runs on AWS Lightsail, and a 60-second demo shows Claude calling a tool that was built from a website.

## Scope IN

- `Dockerfile` (multi-stage: install, build web, slim runtime with Playwright Chromium) and `infra/compose.yaml`: API (serving `/app`), MCP server, fixture site, a shared SQLite volume, and Caddy for automatic HTTPS.
- Production config: `NODE_ENV=production`, header auth off, secrets only from env, health checks, restart policies, log rotation, a nightly SQLite backup to a mounted path.
- `pnpm seed:demo`: a demo tenant, the fixture connection, an approved `search_students` workflow, and a read-only viewer key for public demo visitors. Idempotent.
- `docs/deploy-lightsail.md`: instance size, firewall, DNS, compose up, backup and restore, updates, rollback (previous image tag).
- README rewrite: what it is, a 30-second GIF, screenshots, architecture diagram, quick start, "connect Claude" section, security model, limitations.
- `docs/demo-script.md`: a 60-second script (add site → approve → Claude Code calls the tool → audit log shows the call).
- Release tag `v1.0.0` after merge.

## Scope OUT

- Kubernetes, multi-region, Postgres migration, paid monitoring.

## Acceptance criteria

1. On a fresh machine with only Docker: `cp .env.example .env`, fill in secrets, `docker compose up -d`. The dashboard, MCP and fixture are healthy and the seeded tool is callable within 5 minutes.
2. The Lightsail deployment is reachable over HTTPS. Claude Code connects to it and calls the demo tool. Evidence is recorded here.
3. The CI builds the Docker image on every PR. Image size and cold start are recorded.
4. README media are current (taken from the real deployed app).

## Test plan

- CI: `docker build` plus a compose smoke test (health endpoints plus one MCP call against the fixture inside compose).
- Manual: owner follows the deploy guide line by line on a fresh instance; any deviation becomes a doc fix.

## Waiting for the owner

1. **AWS account and domain**: follow `docs/deploy-lightsail.md` once, about 30 minutes and 12 US dollars a month. This closes acceptance 2 and 4.
2. **`MODEL_API_KEY`**: one AI draft with the real model (open item of phase 10).
3. Then the tag `v1.0.0`. Until then the release is `v0.11.0`, because "1.0" should not claim a deployment nobody has tried.

## What was built

- **`Dockerfile`**: one image for the API with the dashboard, the MCP server, the demo site and the maintenance commands. The browser version comes from the lockfile. `.dockerignore` is a list of what may go in, so secrets and databases cannot slip in.
- **`compose.yaml`**: migrations first, then API, MCP server, demo site and backups. No root, no extra rights, a read-only file system, limited logs, health checks. Production rules win over `.env`. With a domain, Caddy adds HTTPS (`/mcp` and the dashboard on one address).
- **`pnpm seed:demo`**: a tenant with the demo website, one approved tool and three keys (owner, agent, visitor). It uses the API's own routes, so the same checks and audit entries apply. Safe to repeat.
- **`pnpm backup` and `pnpm restore`**: a checked copy while everything runs, every 24 hours in Docker, 14 days kept. Restore checks the copy first and keeps the replaced database.
- **Clean stop**: running requests finish first. Runs that a crash left as "running" are closed after an hour.
- **Dashboard**: the hints for the demo website follow the installation, not a fixed address.
- **Docs**: Docker quick start and an animated walk through the app in the README, `docs/deploy-lightsail.md`, `docs/demo-script.md`, runbook.

## Decisions (delegated by the owner)

- **`compose.yaml` is in the repo root**, not in `infra/`, so that `docker compose up -d` works as the acceptance criterion says.
- **Keys are printed only by `seed:demo`**, when someone runs it, and never by a service: container logs are kept.
- **Caddy keeps no access log**, because it would contain the `x-mcp-key` header.
- **No image registry.** The server builds the image; rolling back means checking out the previous tag. One thing less to secure.
- **The README animation is an animated PNG** of real screens, recorded from a local run. No new tool or dependency was needed.
- No new dependency. `tsx` moved from development to normal dependencies, because the server apps start with it.

## Evidence (2026-12-29, final code)

| Gate | Result | Notes |
|------|--------|-------|
| Lint, typecheck (root + web) | PASS | |
| Vitest | PASS | 313 tests in 45 files, none skipped |
| E2E | PASS | 18 tests in one CI run: 9 flows at 1440 px and 390 px, axe serious/critical 0, 0 console errors |
| Docker image and `infra/smoke-test.sh` | PASS | 21 checks on a fresh Ubuntu machine: [CI run](https://github.com/divyuuu/website-to-agent/actions/runs/52376830143) |

- **Acceptance 1**: on a fresh CI machine with `cp .env.example .env`, all services were healthy **9 seconds** after the start, and the seeded tool answered an MCP call with the right student. Checked in the same run: saved sign-ins, refused local and internal addresses, no root, read-only files, no `.env` in the image, HTTPS for the dashboard and `/mcp`, backup and restore, no keys in the logs.
- **Acceptance 2: OPEN.** Needs the owner's AWS account and domain. The HTTPS part was tested only with a local certificate.
- **Acceptance 3**: CI builds the image for every PR. Size as reported by `docker image inspect`: **367 MB**. Cold start: 9 s.
- **Acceptance 4**: README pictures are current, but recorded from a local run, not from a deployed app.

### Found and fixed during this phase

- **Two servers could crash each other at the start.** The API and the MCP server open the same database. On a new file, one of them could stop with "database is locked", and there was no waiting time at all. A first fix passed locally and failed in CI, because SQLite does not wait while it switches to the write-ahead log. Measured with 6 processes and 60 rounds: 21 failures before the second fix, 0 in three repeats after it. `shared-file.test.ts` now does 40 such rounds.
- **The documented backup could miss data.** The runbook said to copy `app.db`, but the newest data can still be in `app.db-wal`. Replaced by `pnpm backup`, with a test for exactly this case.

## Known limitations

- The deploy guide has not been followed on a real instance.
- One server, one SQLite file. Updating means a short interruption.
- Backups are on the same disk until the owner turns on snapshots or copies them away.
- Everyone with the visitor key sees everything in the demo tenant.

## Rollback

- Revert the merge commit of the PR (`git revert -m 1 <merge commit>`). There is no new migration.
- On a server: check out the previous tag and run `docker compose up -d --build --wait`.

## Human checkpoints

- AWS account and Lightsail instance creation, domain and DNS records (owner only).
- Production secrets (`ENCRYPTION_KEY`, `MODEL_API_KEY`) set on the server by the owner.
- Approve the public demo tenant's exposure level.
- Approve the merge and the `v1.0.0` tag.

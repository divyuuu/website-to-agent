# Phase 11 — Deploy + Demo

Status: IN_PROGRESS
Branch: feat/phase-11-deploy-demo
Started: 2026-12-29
PR: —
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

## Human checkpoints

- AWS account and Lightsail instance creation, domain and DNS records (owner only).
- Production secrets (`ENCRYPTION_KEY`, `MODEL_API_KEY`) set on the server by the owner.
- Approve the public demo tenant's exposure level.
- Approve the merge and the `v1.0.0` tag.

# Phase 9 — One Real Public Website

Status: IN_PROGRESS
Branch: feat/phase-9-real-site
Started: 2026-12-28
PR: —
Approved by owner 2026-12-28: start of phase and all remaining decisions for this phase (delegated).
Author: divyuuu

## Goal

Prove the product on one real, publicly reachable, read-only website that explicitly permits automation, alongside the fixture, without weakening any safety control.

## Proposed target (needs owner approval)

**`https://quotes.toscrape.com`**, a public sandbox built for scraping practice. It has a **login form** (any credentials accepted), tag search, pagination and a list of results. That matches the product story (login → search → read results) without touching anyone's real data. Fallback: `https://books.toscrape.com` (no login).

Before enabling it: check the site's `robots.txt` and terms at that time and record the result here. Rate-limit to at most 1 request per second per connection.

**Checked 2026-12-28:** `https://quotes.toscrape.com/robots.txt` answers 404, so no paths are excluded. `https://toscrape.com` describes the project as a "Web Scraping Sandbox" and lists the quotes login as "any user/passwd works". There is no separate terms page. No CAPTCHA, MFA or bot defense was seen. Target accepted.

## Scope IN

- URL policy as an adapter, not scattered conditionals. `http://localhost` stays allowed in development and test. `https` is allowed only for hosts on an explicit per-connection allowlist that an owner approves (audited). Connections to new origins start `pending` until owner approval.
- SSRF guards: resolve DNS and block private, loopback, link-local and metadata ranges for non-dev hosts. Re-check every redirect and every request via `page.route`. Block downloads, popups and off-origin navigation.
- **Encrypted per-connection credentials**: AES-256-GCM via `node:crypto` (no new dependency), key from `ENCRYPTION_KEY`, write-only API (set or rotate, never read back), and redaction in all logs. Replaces the hardcoded `demo/demo123` login with a declarative `login` precondition that references stored credential fields.
- Workflow steps stay declarative. Any step type added for the real site (for example pagination) is a schema addition with tests.
- One approved workflow on the real site, for example `search_quotes_by_tag` → `[{text, author, tags}]`, exposed over MCP.
- Recorded contract test against a saved HTML snapshot of the real site (CI-safe), plus an opt-in live smoke test (`pnpm test:live`, not in CI).

## Scope OUT

- Write actions of any kind, sites with CAPTCHA, MFA or bot defenses, more than one real site.

## Acceptance criteria

1. Claude Code (via MCP) calls `search_quotes_by_tag` and gets correct, verified results from the live site.
2. SSRF suite passes: private IPs, `169.254.169.254`, DNS rebinding to loopback, redirect to a private host, `file:` and `data:` URLs, off-allowlist redirect. All are blocked and audited.
3. Credentials never appear in the DB in plaintext, in logs, in API responses or in error messages (tests assert this).
4. The fixture flow is unchanged and its tests still pass.

## Test plan

- Unit: URL policy, IP range checks, encryption round-trip and tamper detection, redaction.
- Integration: connection approval flow, credential set or rotate (write-only), runner against the snapshot server.
- E2E: dashboard adds the real-site connection, owner approves the origin, workflow runs.
- Live smoke (manual, opt-in): one real call, recorded in this file.

## Human checkpoints

- Approve the target site, after the robots.txt and terms check.
- Provide `ENCRYPTION_KEY` locally (I'll give the exact command to generate it; never committed).
- Approve the merge.

# Phase 9 — One Real Public Website

Status: DONE
Branch: feat/phase-9-real-site
Started: 2026-12-28
Finished: 2026-12-29
PR: https://github.com/divyuuu/website-to-agent/pull/15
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

## What was built

- **Site policy** (`packages/workflow-engine/src/site-policy.ts`): one place that decides which addresses may be connected. Local http sites for development, exact internal origins the operator lists, or public https sites on the standard port by domain name.
- **Site gateway** (`site-gateway.ts`): a local proxy that is the browser's only way to the network. It accepts only the approved host and port, checks every DNS answer, and connects to the exact address it checked.
- **Owner approval for public websites**: they start as `pending`. Runs and inspections answer 409 until an owner approves them. Disabling and enabling is not a way around that.
- **Encrypted sign-ins** (`packages/connections`, `packages/secrets/src/encryption.ts`): AES-256-GCM, bound to the tenant and website, write-only. `pnpm env:init` creates the key.
- **Workflow steps**: `navigate` can take inputs in the path (`/tag/{tag}/`), and `extractList` reads repeated items that are not a table.
- **Dashboard**: a Websites page (approve, sign-in details, disable), approval inside the setup flow, lists in the inspection result and in the step editor, new audit entries.
- **Manners on public sites**: page loads and data requests at least 1 second apart, no images, fonts or media, styles and scripts reused within a run.

## Decisions (delegated by the owner)

- Sign-in details belong to the website, not to the workflow. A workflow only says that it needs a sign-in (`authenticated_session`, as before), so definitions hold no reference to secrets and approved versions keep working.
- The demo login stays as the fallback for local and internal sites with no saved details, so the quick start needs no extra step. Public sites never fall back to it.
- No pagination step: one page of results was enough for the approved workflow.
- No new external dependency. `packages/inspection` no longer needs its own Playwright.

## Evidence (2026-12-29, final code)

| Gate | Result | Notes |
|------|--------|-------|
| Lint, typecheck (root + web) | PASS | |
| Vitest | PASS | 244 tests in 38 files, none skipped |
| Migrations twice on a temp DB | PASS | `006_public_sites.sql` applied once |
| Build | PASS | 543 KB JS, 165 KB gzip (budget 250 KB) |
| E2E | PASS | 16 tests: 8 flows at 1440 px and 390 px, axe serious/critical 0, 0 console errors, no clipping |
| Fresh clone, README setup commands | PASS | install, `env:init` (twice), migrate, owner key |
| `pnpm test:live` (opt-in) | PASS | 10 quotes in 2464 ms; signed in through the real form and searched in 4202 ms |

- **Acceptance 1**: Claude Code 2.1.217 called `search_quotes_by_tag` with `{"tag":"love"}` over MCP on the live site. It returned 10 quotes in 3748 ms. Texts and authors were identical to a separate download of the page. The same workflow answered 409 `connection_pending` before the website was approved.
- **Acceptance 2**: `site-policy.test.ts`, `site-security.test.ts` (private, loopback and metadata addresses, a name that turns private between two connections, a redirect to the metadata address, a two-hop redirect, fetch, WebSocket, worker, form, popup, beacon and WebRTC) and `apps/api/src/connections.test.ts` (refused addresses, including `file:` and `data:`, are audited). Six protections were switched off one at a time: at least one test failed each time.
- **Acceptance 3**: `connections.test.ts` searches the database files, all answers and the logs for the password. The E2E test also checks the page and every `/connections` answer.
- **Acceptance 4**: the demo-site flow passes unchanged in `e2e/dashboard.spec.ts` and in the API and MCP tests.

### Found and fixed during this phase

- **Redirects could leave the site.** The old guard saw only the first hop of a redirect chain, so a second hop could reach another address. WebRTC packets could also get out. This was in `v0.8.0` and earlier, where only `http://localhost` websites could be connected. A probe test confirmed both, and the gateway closes both.
- **`pnpm inspect` used its own unguarded browser** from Phase 1. It now runs behind the same gateway and refuses public websites, because only the dashboard and API can check an approval.
- **A dialog inside a form** would also have submitted the form behind it (saving sign-in details would have started an inspection). Covered by a component test.

## Known limitations

- A run reads one page of results.
- Pages that load what they need from another domain may not work: only the connected website can be reached.
- The 1-second pause covers page loads and data requests, not styles, scripts or redirect hops. The API and the MCP server count it separately.
- Changing `ENCRYPTION_KEY` means entering sign-in details again; there is no re-encryption command.
- Sites with CAPTCHA, MFA or bot defenses stay out of scope.
- The live site can change at any time. CI uses saved pages, so only `pnpm test:live` would notice.

## Rollback

- Revert the merge commit of the PR (`git revert -m 1 <merge commit>`).
- DB: migration `006_public_sites.sql` only adds two nullable columns and one table, which the earlier code ignores. **Before rolling back, disable every public website**: the earlier code does not know the `pending` state. It does refuse to open addresses that are not `http://localhost`.

## Human checkpoints

- Approve the target site, after the robots.txt and terms check.
- Provide `ENCRYPTION_KEY` locally (I'll give the exact command to generate it; never committed).
- Approve the merge.

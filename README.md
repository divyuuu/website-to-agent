# Website-to-Agent MCP Bridge

[![CI](https://github.com/divyuuu/website-to-agent/actions/workflows/ci.yml/badge.svg)](https://github.com/divyuuu/website-to-agent/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Node 22.13+](https://img.shields.io/badge/node-%E2%89%A5%2022.13-339933)
![TypeScript strict](https://img.shields.io/badge/TypeScript-strict-3178c6)

**Turn an existing website into a small set of safe, reliable tools that AI agents can call, without rebuilding the site.**

Many websites have no API, so an AI agent has to click around and guess. Website-to-Agent replaces the guessing with a fixed recipe: you describe one read-only task (for example "search for a student and read the results table"), a human approves it, and it becomes a tool that agents call through the [Model Context Protocol (MCP)](https://modelcontextprotocol.io).

> **Project status:** works end to end on your own machine, with the demo site included in this repo and with public websites you are allowed to automate. It is packaged for Docker, with a [guide for a small server](docs/deploy-lightsail.md). There is no public demo yet.

![The whole path in the dashboard: add a website, inspect a page, check the drafted steps, approve them, run the tool, connect an agent, read the audit log](docs/images/demo.png)

## Contents

- [How it works](#how-it-works)
- [Features](#features)
- [Quick start](#quick-start)
- [Connect an AI agent](#connect-an-ai-agent)
- [Use the REST API](#use-the-rest-api)
- [Workflow definitions](#workflow-definitions)
- [Architecture](#architecture)
- [Security model](#security-model)
- [Configuration](#configuration)
- [Development](#development)
- [Roadmap](#roadmap)
- [Known limitations](#known-limitations)
- [Documentation](#documentation)

## How it works

```mermaid
flowchart LR
    A[Connect a website] --> B[Describe a read-only task]
    B --> C{Human review}
    C -->|approve| D[Pinned version becomes an MCP tool]
    C -->|reject| B
    D --> E[AI agent calls the tool]
    E --> F[Browser runs the approved steps]
    F --> G[Structured result and audit log entry]
```

1. **Connect** a website by its address and let the dashboard inspect a page. A public website needs an owner's approval first.
2. **Describe** the task as a declarative workflow: open a page, fill a field, click, check, read a table or list. The first draft is built from what was found on the page. If you set up an AI provider, you can also describe the task in one sentence.
3. **Approve** it. Nothing runs without an owner's sign-off, and an approved version can never be edited.
4. **Call** it. Agents see it as a normal MCP tool with typed inputs and get JSON back.

![The review step, listing exactly what a workflow will do before an owner approves it](docs/images/dashboard-review.png)

## Features

- **Web dashboard** at `/app`: guided setup, version comparison, run history with results, audit log, API keys and a page that connects your agent. Works on desktop and mobile.
- **Public websites with guardrails:** an owner approves each one, the browser can reach nothing else, and page loads are kept a second apart.
- **Encrypted sign-ins:** save a login per website. It is write-only: used to sign in, never shown again.
- **Page inspection** that lists a page's fields, buttons, tables and lists, and drafts the workflow steps from them.
- **AI drafting (optional):** describe the task in one sentence and Claude suggests the steps. They can only use what the inspection found, are marked as AI suggestions, and go through the same review.
- **MCP server** over Streamable HTTP, listing only the tools your tenant has approved.
- **REST API** for everything the dashboard does.
- **Safe versioning:** version 1 keeps serving agents while version 2 waits for approval.
- **Roles and API keys:** `owner`, `operator` and `viewer`, with instant revocation.
- **Kill switch:** disable a workflow or a whole website, and its tools disappear from MCP immediately.
- **Audit log, rate limits, concurrency limits and metrics** for every tenant.

## Quick start

### With Docker

**You need** only Docker with Compose 2.24 or newer.

```sh
git clone https://github.com/divyuuu/website-to-agent.git
cd website-to-agent
cp .env.example .env
docker compose up -d --build --wait
docker compose exec api pnpm seed:demo     # a demo tenant with one approved tool; prints your keys once
```

Open http://localhost:3000/app, sign in with the **owner** key, and run the tool `search_students` with `STU-001`. The last command also prints a ready-made line that connects Claude Code.

The demo school website runs inside Docker as `http://demo-site:4100`, so your own browser cannot open it. To save sign-in details for websites, first set `ENCRYPTION_KEY` in `.env` (for example with `openssl rand -base64 32`) and start again.

### With Node.js

**You need** [Node.js](https://nodejs.org) 22.13 or newer and [pnpm](https://pnpm.io) 10.

```sh
git clone https://github.com/divyuuu/website-to-agent.git
cd website-to-agent

pnpm install
pnpm --filter @website-to-agent/workflow-engine exec playwright install chromium   # once
pnpm env:init                                                                      # creates .env with an encryption key
pnpm db:migrate
pnpm keys:create-owner --tenant my-team                                            # prints your key once, copy it
pnpm dev:all
```

`pnpm dev:all` builds the dashboard and starts everything on one shared SQLite database:

| Service | Address |
|---|---|
| Dashboard | http://localhost:3000/app |
| REST API | http://localhost:3000 |
| MCP server | http://localhost:3001/mcp |
| Demo school website | http://localhost:4100 (login `demo` / `demo123`) |

### Build your first tool

With Docker, the demo website's address is `http://demo-site:4100` and it is already connected.

1. Open **http://localhost:3000/app** and sign in with the key you copied.
2. Choose **New workflow** and add the website `http://localhost:4100`.
3. Enter the page path `/students`, tick **Sign in first** and choose **Inspect page**.
4. Check the drafted steps, send them for review, and approve version 1.
5. Run it with student ID `STU-001`:

![The dashboard after a successful run, showing the extracted student row](docs/images/dashboard-run.png)

### Try a real website

[quotes.toscrape.com](https://quotes.toscrape.com) is a public site made for practicing web automation:

1. Choose **New workflow**, add `https://quotes.toscrape.com`, confirm that you are allowed to automate it and approve it.
2. Enter the page path `/tag/love/` and choose **Inspect page**. The dashboard finds the list of quotes.
3. Change the path in step 1 to `/tag/{tag}/`, so the agent can choose the tag. Send it for review and approve it.
4. Run it with the tag `love`.

For your own websites, check their terms first and connect only those you own or may automate.

### Let AI draft the steps (optional)

1. Add an [Anthropic API key](https://platform.claude.com) to `.env` as `MODEL_API_KEY` and restart. Calls are billed to that key.
2. After inspecting a page, the **Task** step has a field for your sentence. For example: *"Search quotes by tag and return the text and author."*
3. Choose **Draft with AI**, look at what changed, edit what you need, and send it for review.

**What is sent to the provider:** your sentence, the page's address and title, the names of its fields, buttons, headings, links and columns, the addresses it links to, and the CSS selectors and length of its lists. Values in tables and lists, passwords and keys are not sent. Page names can still say something private, so leave the feature off for pages where that matters.

## Connect an AI agent

1. In the dashboard, open **Connect an agent** and choose **Create an agent key**. Copy the key: it is shown only once.
2. Choose **Test connection** to see the tools your agent will get.
3. Copy the ready-made command for Claude Code and run it in a terminal. It looks like this:

   ```sh
   claude mcp add --transport http website-to-agent http://localhost:3001/mcp \
     --header "x-mcp-key: w2a_your_operator_key"
   ```

4. Ask your agent: *"Use the search_students tool to look up STU-002."*

The tool returns:

```json
{
  "status": "succeeded",
  "executionId": "9f27ee57-6494-4931-8a17-d8c9225a7876",
  "version": 1,
  "extracted": {
    "fields": ["id", "name", "results"],
    "rows": [
      { "id": "STU-002", "name": "Diya Patel", "results": "Math:76, English:84" }
    ]
  }
}
```

Any client that supports Streamable HTTP with custom headers can connect the same way. See [docs/connect-your-agent.md](docs/connect-your-agent.md) for details and troubleshooting.

## Use the REST API

Everything in the dashboard is also available over HTTP. Send a key in the `x-mcp-key` header with every request. For example, run an approved workflow:

```sh
curl -X POST http://localhost:3000/executions \
  -H "x-mcp-key: $W2A_KEY" \
  -H "content-type: application/json" \
  -d '{"workflowId":"<workflow id>","inputs":{"student_id":"STU-001"}}'
```

| Endpoint | Purpose | Minimum role |
|---|---|---|
| `GET /connections`, `POST /connections` | List websites, or connect one | viewer / operator |
| `POST /inspections`, `GET /inspections/:id` | Inspect a page in the background, then read what was found | operator / viewer |
| `POST /inspections/:id/draft` | Let AI draft a definition from an inspection, as `{ "task": "..." }`. Nothing is saved as a workflow | operator |
| `GET /workflows`, `GET /workflows/:id` | List workflows, or see one with all its versions | viewer |
| `POST /workflows` | Create an empty workflow | operator |
| `GET /workflows/:id/versions/:version` | One version with its full definition | viewer |
| `POST /workflows/:id/propose` | Submit a version for review, as `{ "definition": { ... } }` | operator |
| `POST /workflows/:id/approve`, `/reject` | Decide on the proposed version | owner |
| `POST /workflows/:id/disable`, `/enable` | Kill switch for one workflow | owner |
| `POST /connections/:id/approve` | Allow a public website to be opened | owner |
| `POST /connections/:id/disable`, `/enable` | Kill switch for a whole website | owner |
| `POST /connections/:id/sign-in`, `/sign-in/remove` | Save or delete the website's login (never returned) | owner |
| `POST /executions` | Run an approved workflow (optional `idempotencyKey`) | operator |
| `GET /executions` | Run history, newest first (`limit`, `before`, `status`, `workflowId`) | viewer |
| `GET /executions/:id` | One run with its status, duration, result or error | viewer |
| `GET /audit-events` | Audit log, newest first (`limit`, `before`, `action`) | viewer |
| `GET /mcp-keys`, `POST /mcp-keys`, `POST /mcp-keys/:id/revoke` | Manage API keys | owner |
| `GET /me`, `POST /mcp-check` | Who a key belongs to, and which MCP tools it can see | viewer |
| `GET /metrics` | Run counts, durations and rate-limit counters | viewer |
| `GET /health`, `GET /ready` | Service checks | none |

Errors use one shape, `{ "ok": false, "error": "..." }`, with status 400, 401, 403, 404, 409 or 429. An AI draft can also answer 422 (no usable draft). 503 means that something is not set up or not reachable: `ENCRYPTION_KEY`, or the AI provider.

## Workflow definitions

A workflow is data, not code. This is what the dashboard drafts for the demo site; you can edit it as a form or as JSON:

```json
{
  "name": "search_students",
  "version": 1,
  "risk": "read_only",
  "inputs": {
    "student_id": { "type": "string", "required": true, "maxLength": 40 }
  },
  "preconditions": ["authenticated_session"],
  "steps": [
    { "navigate": "/students" },
    { "fill": { "locator": { "role": "textbox", "name": "Student ID" }, "valueFrom": "inputs.student_id" } },
    { "click": { "locator": { "role": "button", "name": "Search" } } },
    { "assert": { "locator": { "role": "heading", "name": "Student Results" } } },
    {
      "extract": {
        "fields": ["id", "name", "results"],
        "columns": { "id": "ID", "name": "Name", "results": "Results" }
      }
    }
  ],
  "output": { "type": "object", "fields": ["id", "name", "results"] }
}
```

| Step | What it does |
|---|---|
| `navigate` | Opens a path on the connected site (absolute URLs are rejected). `/tag/{tag}/` puts the input `tag` into the path |
| `fill`, `select` | Enters an input value into a field |
| `click` | Clicks an element, found by its accessible role and name |
| `waitFor` | Waits for an element, up to 15 seconds |
| `assert` | Fails the run if an expected element is missing |
| `extract` | Reads a results table; `columns` maps each field to a column header |
| `extractList` | Reads repeated items that are not a table, one row per item, with a CSS selector for each field |

Inspecting a page in the dashboard shows which fields, buttons, tables and lists it offers. From a terminal, use `pnpm inspect --url http://localhost:4100/`.

## Architecture

```mermaid
flowchart TB
    Agent[MCP client] -->|x-mcp-key| MCP[apps/mcp-server :3001]
    Person[Dashboard or curl] -->|x-mcp-key| API[apps/api :3000]
    MCP --> Exec[packages/execution]
    API --> Exec
    Exec --> Engine[packages/workflow-engine]
    Engine -->|Playwright| Site[Connected website]
    Proxy[Caddy, HTTPS on a server] -.-> API
    Proxy -.-> MCP
    MCP --> DB[(SQLite)]
    API --> DB
    Exec --> DB
```

The API and the MCP server share **one execution path**, so roles, approval, kill switches, limits and auditing behave the same on both.

**Built with** TypeScript, Fastify, the MCP SDK, Playwright, Zod, SQLite (`node:sqlite`), React, Vite, Tailwind CSS, Vitest and pnpm workspaces.

```
apps/
  api/                 REST API, also serves the built dashboard at /app
  web/                 dashboard (React + Vite)
  mcp-server/          MCP endpoint (POST /mcp)
packages/
  execution/           the single execution path used by both apps
  connections/         encrypted sign-in details for each website
  workflow-engine/     workflow schema, version lifecycle, site rules, Playwright runner
  tool-registry/       approved workflow versions as MCP tools
  auth/                API keys, roles, owner-key command
  database/            SQLite migrations and tenant-scoped helpers
  inspection/          page inspection for the dashboard and the CLI
  ai-drafting/         one sentence + an inspection → a checked draft (optional)
  config/  contracts/  observability/  rate-limit/  secrets/
  test-fixtures/       demo school website, saved pages of quotes.toscrape.com
e2e/                   browser end-to-end tests
infra/                 HTTPS proxy settings and the smoke test for the Docker stack
docs/                  guides and runbook
phases/                build log: scope, evidence and status of every phase
```

## Security model

- **Human approval first.** Only versions approved by an owner can run, and approved versions are immutable.
- **Read-only by design.** The schema accepts only `read_only` workflows built from the steps above; there is no way to run custom code. The engine cannot tell what a button does on the site, so reviewers should check every `click`.
- **Stays on the site.** The browser's only way to the network is a gateway that connects to the approved website and nothing else. Redirects, scripts and other hosts are refused.
- **No way into private networks.** Public websites must use https and a public domain name. Every address that name resolves to is checked, and the connection goes to the exact address that was checked.
- **AI only suggests.** Page text is passed to the model as data. Its answer is checked in code: every step must match something the inspection found, on the same website, and buttons that sound like a change (delete, pay, sign out) are refused. It cannot propose, approve or run anything.
- **Website passwords are encrypted** with AES-256-GCM, using a key that is not in the database. They are never returned by the API and are removed from results, logs and error messages.
- **Tenant isolation.** Every query is limited to the tenant that owns the API key.
- **Keys are never stored in plain text.** Only a SHA-256 hash is kept.
- **Everything is traceable.** Runs, approvals, inspections and key changes are written to an audit log. Stored results and error messages are redacted and size-limited.
- **The dashboard keeps your key in the browser tab only.** Closing the tab signs you out, and a strict content security policy blocks foreign scripts.

In local development only (`NODE_ENV=development`), the `x-tenant-id` header can act as owner for a tenant that has no owner key yet; `pnpm keys:create-owner` is the recommended way to start. Never enable the header on a shared machine.

## Configuration

Settings come from `.env` in the repo root. Variables set in your shell take priority.

| Variable | Default | Purpose |
|---|---|---|
| `NODE_ENV` | `development` | Use `production` on any shared host |
| `API_PORT` / `MCP_PORT` / `FIXTURE_PORT` | `3000` / `3001` / `4100` | Service ports |
| `MCP_PUBLIC_URL` | `http://localhost:<MCP_PORT>/mcp` | MCP address shown on the **Connect an agent** page |
| `DATABASE_PATH` | `./data/app.db` | SQLite file, relative to the repo root |
| `ALLOW_HEADER_AUTH` | unset | `false` requires API keys everywhere |
| `ENCRYPTION_KEY` | unset | Encrypts saved website sign-ins. Created by `pnpm env:init`; back it up |
| `ALLOW_LOCAL_SITES` | `true`, in production `false` | Whether `http://localhost` websites can be connected |
| `INTERNAL_SITE_ORIGINS` | unset | Exact origins on a private network that may be connected, comma-separated |
| `SITE_REQUEST_INTERVAL_MS` | `1000` | Minimum time between page loads on one public website |
| `MODEL_API_KEY` | unset | Anthropic API key for AI drafting. Unset = the feature is off and hidden |
| `MODEL_NAME` | `claude-opus-5-6` | Model used for drafting. The default needs 30-day data retention on your Anthropic account |
| `MODEL_PROVIDER` | `anthropic` | The only provider so far |
| `AI_DRAFTS_PER_DAY` | `20` | AI drafts per tenant in any 24 hours; failed ones count too |
| `EXEC_RATE_LIMIT_PER_MIN` | `30` | Runs per minute, per tenant |
| `EXEC_MAX_CONCURRENT` | `2` | Simultaneous runs, per tenant |
| `EXEC_TIMEOUT_MS` | `30000` | Time limit for one run |
| `BACKUP_DIR` / `BACKUP_KEEP_DAYS` | `./backups` / `14` | Where `pnpm backup` writes copies of the database, and for how many days it keeps them |
| `DEMO_SITE_URL` | `http://localhost:4100`, in production unset | Address of the demo website, for the hints in the dashboard and `pnpm seed:demo` |
| `MCP_INTERNAL_URL` | same as `MCP_PUBLIC_URL` | Address at which the API itself reaches the MCP server |
| `EXEC_RETENTION_DAYS` | `90` | Age in days at which `pnpm retention` deletes old runs, inspections and AI drafts |

`compose.yaml` sets the addresses, paths and production rules for Docker, so they need no change there. For a server with a domain, add `COMPOSE_PROFILES=https`, `SITE_DOMAIN`, `APP_BASE_URL` and `MCP_PUBLIC_URL`, as the [deploy guide](docs/deploy-lightsail.md) shows.

## Development

| Command | What it does |
|---|---|
| `pnpm dev:all` | Build the dashboard, then run the demo site, API and MCP server together |
| `pnpm web:dev` | Dashboard with live reload on http://localhost:5173/app/ (needs the API running) |
| `pnpm build` | Build the dashboard into `apps/web/dist` |
| `pnpm dev` / `pnpm mcp:dev` / `pnpm fixture:dev` | One service at a time |
| `pnpm lint` / `pnpm typecheck` | Static checks |
| `pnpm test` | Unit, component and integration tests, including real Chromium runs |
| `pnpm test:e2e` | Dashboard flows at desktop and mobile sizes, with accessibility and console-error checks |
| `pnpm test:live` | Opt-in check against the real quotes.toscrape.com (not part of CI) |
| `pnpm db:migrate` | Apply database migrations |
| `pnpm seed:demo` | Set up a tenant with the demo website, one approved tool and three keys. Safe to repeat |
| `pnpm backup` / `pnpm restore <file>` | Copy the database while everything runs / replace it with a copy |
| `bash infra/smoke-test.sh` | Start the Docker stack and use it like a person and an agent would (needs Docker) |

CI runs the checks and builds and tests the Docker stack on every pull request. To contribute, branch from `main`, add tests for your change and open a pull request.

## Roadmap

| Stage | Status |
|---|---|
| Demo site, inspection, workflow schema, approval and execution engine | Built |
| MCP server, API keys, roles, tenant isolation and audit log | Built |
| Limits, metrics, stabilization and E2E tests | Built |
| Web dashboard: guided setup, run history, audit log, key management, agent connection | Built |
| Public websites with owner approval, encrypted sign-ins and network guardrails | Built |
| AI-assisted workflow drafting, always with human approval | Built |
| Docker packaging, HTTPS, nightly backups, demo data and deploy guide | Built |
| Public hosted demo and `v1.0.0` | Planned |

Detailed scope and evidence for each phase are in [phases/00-overview.md](phases/00-overview.md).

## Known limitations

- Websites protected by a CAPTCHA, two-factor login or bot detection are not supported, on purpose.
- Pages that need scripts or styles from another domain may not work, because only the connected website can be reached.
- A run reads one page of results. There is no step for going through several pages yet.
- Local websites without saved sign-in details use the demo site's login.
- Without AI, drafted steps are rule-based: they work well for a search form, a results table or a list, and need editing for other pages.
- An AI draft uses one inspected page, and is available when you create a workflow, not yet for a new version of one.
- Stored results are limited to 64 KB per run. The agent still receives the full result.
- It runs on one server with one SQLite file. Several servers cannot share it.
- The API and the MCP server count rate limits, and the pause between page loads, separately.
- The MCP endpoint is tested with the official MCP SDK client and Claude Code. Claude Desktop has not been verified.

## Documentation

- [Connect your agent](docs/connect-your-agent.md): client setup and troubleshooting
- [Deploy on AWS Lightsail](docs/deploy-lightsail.md): a small server with HTTPS, backups, updates and rollback
- [60-second demo](docs/demo-script.md): what to show and what to say
- [Runbook](docs/runbook.md): backups, keys, kill switch, monitoring and incidents
- [Phase log](phases/00-overview.md): what was built, when, and the evidence for it

## License

[MIT](LICENSE) © divyuuu

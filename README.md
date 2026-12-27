# Website-to-Agent MCP Bridge

[![CI](https://github.com/divyuuu/website-to-agent/actions/workflows/ci.yml/badge.svg)](https://github.com/divyuuu/website-to-agent/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Node 22.13+](https://img.shields.io/badge/node-%E2%89%A5%2022.13-339933)
![TypeScript strict](https://img.shields.io/badge/TypeScript-strict-3178c6)

**Turn an existing website into a small set of safe, reliable tools that AI agents can call, without rebuilding the site.**

Many websites have no API, so an AI agent has to click around and guess. Website-to-Agent replaces the guessing with a fixed recipe: you describe one read-only task (for example "search for a student and read the results table"), a human approves it, and it becomes a tool that agents call through the [Model Context Protocol (MCP)](https://modelcontextprotocol.io).

> **Project status:** the core works end to end on your own machine, against the demo site included in this repo. Real public websites, a full dashboard and deployment are still [on the roadmap](#roadmap).

![The review step of the admin wizard, listing exactly what a workflow will do before it is approved](docs/images/admin-review.png)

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

1. **Connect** a website by its base URL.
2. **Describe** the task as a declarative workflow: open a page, fill a field, click, check, read a table.
3. **Approve** it. Nothing runs without an owner's sign-off, and an approved version can never be edited.
4. **Call** it. Agents see it as a normal MCP tool with typed inputs and get JSON back.

## Features

- **Guided setup UI** at `/admin`: five steps from connecting a site to running a workflow, on desktop and mobile.
- **MCP server** over Streamable HTTP, listing only the tools your tenant has approved.
- **REST API** for connections, workflows, executions, keys and metrics.
- **Safe versioning:** version 1 keeps serving agents while version 2 waits for approval.
- **Roles and API keys:** `owner`, `operator` and `viewer`, with instant revocation.
- **Kill switch:** disable a workflow or a whole website, and its tools disappear from MCP immediately.
- **Audit log, rate limits, concurrency limits and metrics** for every tenant.
- **Page inspection CLI** that lists a page's fields, buttons and tables to help you write workflows.

## Quick start

**You need** [Node.js](https://nodejs.org) 22.13 or newer and [pnpm](https://pnpm.io) 10.

```sh
git clone https://github.com/divyuuu/website-to-agent.git
cd website-to-agent

pnpm install
pnpm --filter @website-to-agent/workflow-engine exec playwright install chromium   # once
cp .env.example .env                                                               # optional, defaults work
pnpm db:migrate
pnpm dev:all
```

`pnpm dev:all` starts everything on one shared SQLite database:

| Service | Address |
|---|---|
| Admin UI and REST API | http://localhost:3000/admin |
| MCP server | http://localhost:3001/mcp |
| Demo school website | http://localhost:4100 (login `demo` / `demo123`) |

Open **http://localhost:3000/admin** and follow the five steps. The example workflow is already filled in, so you can approve it and run it with student ID `STU-001`:

![The admin wizard after a successful run, showing the extracted student row](docs/images/admin-result.png)

## Connect an AI agent

1. In `/admin`, finish the five steps so that `search_students` is approved.
2. Open **Advanced tools → API keys** and create a key with the `operator` role. Copy it right away: it is shown only once.
3. Point your MCP client at `http://localhost:3001/mcp` with the key in the `x-mcp-key` header. For Claude Code:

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
    "fields": ["student_id", "name", "results"],
    "rows": [
      { "student_id": "STU-002", "name": "Diya Patel", "results": "Math:76, English:84" }
    ]
  }
}
```

Any client that supports Streamable HTTP with custom headers can connect the same way. See [docs/connect-your-agent.md](docs/connect-your-agent.md) for details and troubleshooting.

## Use the REST API

Create the first owner key for a tenant from the command line:

```sh
pnpm keys:create-owner --tenant demo
```

Send a key in the `x-mcp-key` header with every request. For example, run an approved workflow:

```sh
curl -X POST http://localhost:3000/executions \
  -H "x-mcp-key: $W2A_KEY" \
  -H "content-type: application/json" \
  -d '{"workflowId":"<workflow id>","inputs":{"student_id":"STU-001"}}'
```

| Endpoint | Purpose | Minimum role |
|---|---|---|
| `POST /connections` | Connect a website | operator |
| `GET /workflows`, `GET /workflows/:id` | List workflows, or see one with all its versions | viewer |
| `POST /workflows` | Create an empty workflow | operator |
| `POST /workflows/:id/propose` | Submit a version for review, as `{ "definition": { ... } }` | operator |
| `POST /workflows/:id/approve`, `/reject` | Decide on the proposed version | owner |
| `POST /workflows/:id/disable`, `/enable` | Kill switch for one workflow | owner |
| `POST /connections/:id/disable`, `/enable` | Kill switch for a whole website | owner |
| `POST /executions` | Run an approved workflow (optional `idempotencyKey`) | operator |
| `GET /executions/:id` | Status and duration of a run | viewer |
| `GET /mcp-keys`, `POST /mcp-keys`, `POST /mcp-keys/:id/revoke` | Manage API keys | owner |
| `GET /metrics` | Run counts, durations and rate-limit counters | viewer |
| `GET /health`, `GET /ready` | Service checks | none |

Errors use one shape, `{ "ok": false, "error": "..." }`, with status 400, 401, 403, 404, 409 or 429.

## Workflow definitions

A workflow is data, not code. This is the example that ships with the wizard:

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
        "fields": ["student_id", "name", "results"],
        "columns": { "student_id": "ID", "name": "Name", "results": "Results" }
      }
    }
  ],
  "output": { "type": "object", "fields": ["student_id", "name", "results"] }
}
```

| Step | What it does |
|---|---|
| `navigate` | Opens a path on the connected site (absolute URLs are rejected) |
| `fill`, `select` | Enters an input value into a field |
| `click` | Clicks an element, found by its accessible role and name |
| `waitFor` | Waits for an element, up to 15 seconds |
| `assert` | Fails the run if an expected element is missing |
| `extract` | Reads a results table; `columns` maps each field to a column header |

To see which fields and buttons a local page offers, run `pnpm inspect --url http://localhost:4100/`.

## Architecture

```mermaid
flowchart TB
    Agent[MCP client] -->|x-mcp-key| MCP[apps/mcp-server :3001]
    Person[Browser or curl] -->|x-mcp-key| API[apps/api and admin UI :3000]
    MCP --> Exec[packages/execution]
    API --> Exec
    Exec --> Engine[packages/workflow-engine]
    Engine -->|Playwright| Site[Connected website]
    MCP --> DB[(SQLite)]
    API --> DB
    Exec --> DB
```

The API and the MCP server share **one execution path**, so roles, approval, kill switches, limits and auditing behave the same on both.

**Built with** TypeScript, Fastify, the MCP SDK, Playwright, Zod, SQLite (`node:sqlite`), Vitest and pnpm workspaces.

```
apps/
  api/                 REST API and the /admin setup UI
  mcp-server/          MCP endpoint (POST /mcp)
packages/
  execution/           the single execution path used by both apps
  workflow-engine/     workflow schema, version lifecycle, Playwright runner
  tool-registry/       approved workflow versions as MCP tools
  auth/                API keys, roles, owner-key command
  database/            SQLite migrations and tenant-scoped helpers
  inspection/          page inspection CLI
  config/  contracts/  observability/  rate-limit/  secrets/
  test-fixtures/site/  demo school website
e2e/                   browser end-to-end tests
docs/                  guides and runbook
phases/                build log: scope, evidence and status of every phase
```

## Security model

- **Human approval first.** Only versions approved by an owner can run, and approved versions are immutable.
- **Read-only by design.** The schema accepts only `read_only` workflows built from the seven steps above; there is no way to run custom code. The engine cannot tell what a button does on the site, so reviewers should check every `click`.
- **Stays on the site.** HTTP requests and redirects that leave the connected website's origin are blocked.
- **Tenant isolation.** Every query is limited to the tenant that owns the API key.
- **Keys are never stored in plain text.** Only a SHA-256 hash is kept.
- **Everything is traceable.** Runs, approvals and key changes are written to an audit log, and error messages are redacted.

In local development only (`NODE_ENV=development`), the `x-tenant-id` header can act as owner for a tenant that has no owner key yet; this is how `/admin` works before you create a key. Never enable it on a shared machine.

## Configuration

Settings come from `.env` in the repo root. Variables set in your shell take priority.

| Variable | Default | Purpose |
|---|---|---|
| `NODE_ENV` | `development` | Use `production` on any shared host |
| `API_PORT` / `MCP_PORT` / `FIXTURE_PORT` | `3000` / `3001` / `4100` | Service ports |
| `DATABASE_PATH` | `./data/app.db` | SQLite file, relative to the repo root |
| `ALLOW_HEADER_AUTH` | unset | `false` requires API keys everywhere |
| `EXEC_RATE_LIMIT_PER_MIN` | `30` | Runs per minute, per tenant |
| `EXEC_MAX_CONCURRENT` | `2` | Simultaneous runs, per tenant |
| `EXEC_TIMEOUT_MS` | `30000` | Time limit for one run |
| `EXEC_RETENTION_DAYS` | `90` | Age at which `pnpm retention` deletes old runs |

## Development

| Command | What it does |
|---|---|
| `pnpm dev:all` | Demo site, API and MCP server together |
| `pnpm dev` / `pnpm mcp:dev` / `pnpm fixture:dev` | One service at a time |
| `pnpm lint` / `pnpm typecheck` | Static checks |
| `pnpm test` | Unit and integration tests, including real Chromium runs |
| `pnpm test:e2e` | The `/admin` flow at desktop and mobile sizes, with accessibility and console-error checks |
| `pnpm db:migrate` | Apply database migrations |

CI runs all of these checks on every pull request. To contribute, branch from `main`, add tests for your change and open a pull request.

## Roadmap

| Stage | Status |
|---|---|
| Demo site, inspection, workflow schema, approval and execution engine | Built |
| MCP server, API keys, roles, tenant isolation and audit log | Built |
| Guided `/admin` UI, limits, metrics, stabilization and E2E tests | Built |
| Web dashboard: run history, audit viewer, key management | Planned |
| First real public website, with encrypted credentials for each site | Planned |
| AI-assisted workflow drafting, always with human approval | Planned |
| Docker packaging, hosted demo and `v1.0.0` | Planned |

Detailed scope and evidence for each phase are in [phases/00-overview.md](phases/00-overview.md).

## Known limitations

- Only `http://localhost` websites can be connected for now.
- Workflows that need a login use the demo site's credentials; per-site credentials are planned.
- Workflows are written as JSON, by hand or starting from the wizard's example.
- Run history keeps status and duration, not the extracted data.
- The API and the MCP server count rate limits separately.
- The MCP endpoint is tested with the official MCP SDK client and Claude Code. Claude Desktop has not been verified.

## Documentation

- [Connect your agent](docs/connect-your-agent.md): client setup and troubleshooting
- [Runbook](docs/runbook.md): backups, keys, kill switch, monitoring and incidents
- [Phase log](phases/00-overview.md): what was built, when, and the evidence for it

## License

[MIT](LICENSE) © divyuuu

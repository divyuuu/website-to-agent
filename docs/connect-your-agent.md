# Connect your agent

Author: divyuuu

The MCP server speaks Streamable HTTP at `POST /mcp` (default `http://localhost:3001/mcp`).
Every request needs an API key in the `x-mcp-key` header. The key decides the tenant and the role:
`operator` and `owner` keys can call tools; `viewer` keys can list them but every call is refused.

## 1. Start the stack and get an agent key

```sh
pnpm install
pnpm env:init                             # creates .env
pnpm db:migrate
pnpm keys:create-owner --tenant my-team   # prints your owner key once
pnpm dev:all                              # dashboard + API :3000, MCP :3001, demo site :4100
```

1. Open `http://localhost:3000/app`, sign in with the owner key and go through **New workflow** (add the demo
   site, inspect `/students`, review, approve, run). The approved workflow becomes the MCP tool `search_students`.
2. Open **Connect an agent** and choose **Create an agent key** (role `operator`, shown once). **Test connection**
   asks the MCP server for its tools with that key. The page also has the finished command for step 2 below.

   From a shell with an owner key instead:

   ```sh
   curl -s -X POST http://localhost:3000/mcp-keys \
     -H "x-mcp-key: $OWNER_KEY" -H "content-type: application/json" \
     -d '{"name":"my-agent","role":"operator"}'
   ```

If agents reach the MCP server at another address, set `MCP_PUBLIC_URL` so the page shows the right one.

## 2. Claude Code

```sh
claude mcp add --transport http website-to-agent http://localhost:3001/mcp \
  --header "x-mcp-key: w2a_your_operator_key"
claude mcp list          # website-to-agent should show as connected
```

Then, in a session, ask for example: *"Use the search_students tool to look up STU-002."*
The answer comes from the demo site through the approved workflow. Each call shows up under
**Run history** and **Audit log** with the agent's key name.

Remove it with `claude mcp remove website-to-agent`.

## 3. Other MCP clients

Any client that supports Streamable HTTP with custom headers works with the same URL and header.
For a quick manual check, the repo's own SDK probe is the reference:
`apps/mcp-server/src/server.test.ts` (list + call with a real MCP SDK client).

Claude Desktop needs a local bridge for header-authenticated HTTP servers; that path has
not been verified for this project yet.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `401 unauthorized` | Missing, mistyped or revoked key | Create a new key, check the header name is `x-mcp-key` |
| `tools/list` is empty | No approved version, the website is not approved, or one of them is disabled | Approve or enable it on the workflow's page or the **Websites** page |
| Call returns `blocked_for_auth` | The website refused the saved sign-in details, or none are saved | An owner saves them on the **Websites** page |
| Call returns `forbidden` | Viewer key | Use an `operator` key |
| Call returns `rate_limited` | Per-tenant limit (`EXEC_RATE_LIMIT_PER_MIN`, `EXEC_MAX_CONCURRENT`) | Wait `retryAfterSec` |
| Call returns `invalid_input` | Argument missing, too long or not a string | Check the tool's input schema in `tools/list` |

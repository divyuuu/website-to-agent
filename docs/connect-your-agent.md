# Connect your agent

Author: divyuuu

The MCP server speaks Streamable HTTP at `POST /mcp` (default `http://localhost:3001/mcp`).
Every request needs an API key in the `x-mcp-key` header. The key decides the tenant and the role:
`operator` and `owner` keys can call tools; `viewer` keys can list them but every call is refused.

## 1. Start the stack and get an agent key

```sh
pnpm install
pnpm db:migrate
pnpm dev:all            # fixture :4100, API + /admin :3000, MCP :3001, one shared database
```

1. Open `http://localhost:3000/admin`, go through the five steps (connect the demo site, create, propose,
   approve, run). The approved workflow becomes the MCP tool `search_students`.
2. Create a key for the agent: **Advanced tools → API keys**, role `operator`, copy the secret
   (it is shown once). Or from a shell with an owner key:

   ```sh
   curl -s -X POST http://localhost:3000/mcp-keys \
     -H "x-mcp-key: $OWNER_KEY" -H "content-type: application/json" \
     -d '{"name":"my-agent","role":"operator"}'
   ```

No owner key yet? `pnpm keys:create-owner --tenant default` prints one.

## 2. Claude Code

```sh
claude mcp add --transport http website-to-agent http://localhost:3001/mcp \
  --header "x-mcp-key: w2a_your_operator_key"
claude mcp list          # website-to-agent should show as connected
```

Then, in a session, ask for example: *"Use the search_students tool to look up STU-002."*
The answer comes from the demo site through the approved workflow. Each call shows up in
`audit_events` as `execution.run` with the agent key as the actor.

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
| `tools/list` is empty | No approved version, or the workflow/connection is disabled | Approve in `/admin`, or re-enable via `POST /workflows/:id/enable` / `POST /connections/:id/enable` |
| Call returns `forbidden` | Viewer key | Use an `operator` key |
| Call returns `rate_limited` | Per-tenant limit (`EXEC_RATE_LIMIT_PER_MIN`, `EXEC_MAX_CONCURRENT`) | Wait `retryAfterSec` |
| Call returns `invalid_input` | Argument missing, too long or not a string | Check the tool's input schema in `tools/list` |

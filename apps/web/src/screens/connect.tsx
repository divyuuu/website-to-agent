import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CircleCheck } from "lucide-react";
import { useState } from "react";
import { CopyButton } from "../components/copy-button.js";
import { PageHeader } from "../components/page-header.js";
import { Button } from "../components/ui/button.js";
import { Card, CardTitle } from "../components/ui/card.js";
import { TextField } from "../components/ui/field.js";
import { ErrorState } from "../components/ui/states.js";
import { Tabs } from "../components/ui/tabs.js";
import { createdKeySchema, mcpCheckSchema } from "../lib/schemas.js";
import { useSession } from "../lib/session.js";

const PLACEHOLDER = "w2a_your_operator_key";

function CodeBlock({ code, label }: { code: string; label: string }) {
  return (
    <div>
      <pre tabIndex={0} role="region" aria-label={label} className="overflow-x-auto rounded-control border border-line bg-bg p-4 font-mono text-[13px] leading-relaxed">
        {code}
      </pre>
      <div className="mt-3">
        <CopyButton text={code} label="Copy" />
      </div>
    </div>
  );
}

export function ConnectScreen() {
  const { request, me, can } = useSession();
  const queryClient = useQueryClient();
  const [key, setKey] = useState("");
  const [tab, setTab] = useState("claude-code");
  const create = useMutation({
    mutationFn: () => request(createdKeySchema, "/mcp-keys", { body: { name: "agent", role: "operator" } }),
    onSuccess: ({ plaintext }) => {
      setKey(plaintext);
      check.reset();
      void queryClient.invalidateQueries({ queryKey: ["keys"] });
    },
  });
  const check = useMutation({ mutationFn: () => request(mcpCheckSchema, "/mcp-check", { body: {}, key: key.trim() }) });
  const shown = key.trim() || PLACEHOLDER;
  // One line, so the same command works in bash, zsh, PowerShell and cmd.
  const claudeCode = `claude mcp add --transport http website-to-agent ${me.mcpUrl} --header "x-mcp-key: ${shown}"`;
  const json = JSON.stringify({ mcpServers: { "website-to-agent": { type: "http", url: me.mcpUrl, headers: { "x-mcp-key": shown } } } }, null, 2);

  return (
    <>
      <PageHeader title="Connect an agent">Your approved workflows become tools in any agent that supports MCP.</PageHeader>
      <div className="grid gap-6">
        <Card>
          <CardTitle hint="Agents need an operator key. It stays on this page until you leave.">1. Choose a key for the agent</CardTitle>
          <div className="grid gap-4">
            <TextField
              label="Agent key"
              placeholder="w2a_…"
              className="font-mono text-sm"
              value={key}
              onChange={(e) => {
                setKey(e.target.value);
                check.reset();
              }}
              hint={can("owner") ? "Paste an existing key, or create a new one." : "Ask an owner for an operator key."}
            />
            {can("owner") && (
              <div>
                <Button variant="secondary" loading={create.isPending} onClick={() => create.mutate()}>
                  Create an agent key
                </Button>
              </div>
            )}
            {create.data && key === create.data.plaintext && <p className="text-sm text-warn">Save this key now. It is not shown again after you leave this page.</p>}
            {create.error && <ErrorState error={create.error} />}
          </div>
        </Card>
        <Card>
          <CardTitle>2. Add it to your agent</CardTitle>
          <Tabs
            label="Agent"
            value={tab}
            onChange={setTab}
            items={[
              {
                value: "claude-code",
                label: "Claude Code",
                content: (
                  <div className="grid gap-3 text-sm">
                    <p className="text-muted">Run this in a terminal, then start a session and ask for something your workflow can answer.</p>
                    <CodeBlock code={claudeCode} label="Claude Code command" />
                  </div>
                ),
              },
              {
                value: "other",
                label: "Other MCP clients",
                content: (
                  <div className="grid gap-3 text-sm">
                    <p className="text-muted">
                      For clients that read an <code>mcpServers</code> file and support Streamable HTTP with custom headers. Claude Desktop has not been tested yet.
                    </p>
                    <CodeBlock code={json} label="MCP client configuration" />
                  </div>
                ),
              },
            ]}
          />
        </Card>
        <Card>
          <CardTitle hint="Asks the MCP server for its tools with this key, as your agent will.">3. Test the connection</CardTitle>
          <Button variant="secondary" disabled={!key.trim()} loading={check.isPending} onClick={() => check.mutate()}>
            Test connection
          </Button>
          <div className="mt-4" aria-live="polite">
            {check.error && <ErrorState error={check.error instanceof Error && "status" in check.error && check.error.status === 401 ? "This key was not accepted. It may be mistyped or revoked." : check.error} />}
            {check.data && !check.data.connected && <ErrorState error={check.data.error} />}
            {check.data?.connected && (
              <div className="flex gap-3 rounded-control border border-ok/30 bg-ok/5 p-4 text-sm">
                <CircleCheck className="size-5 shrink-0 text-ok" aria-hidden />
                <div className="min-w-0">
                  <p className="font-semibold">Connected in {check.data.latencyMs} ms</p>
                  <p className="mt-1 break-words text-muted">
                    {check.data.tools.length ? `Tools your agent can see: ${check.data.tools.join(", ")}` : "No tools yet. Approve a workflow and it appears here."}
                  </p>
                </div>
              </div>
            )}
          </div>
        </Card>
      </div>
    </>
  );
}

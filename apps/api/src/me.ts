import type { FastifyInstance } from "fastify";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { redactText } from "@website-to-agent/secrets";
import { authOf, emptyBody, parse } from "./http.js";

const toolsListSchema = z.object({
  result: z.object({ tools: z.array(z.object({ name: z.string().max(80) })).max(500) }),
});

/** Streamable HTTP servers answer with JSON or with one server-sent event that carries the JSON. */
function parseRpcBody(text: string): unknown {
  const data = text.split(/\r?\n/).find((line) => line.startsWith("data:"));
  return JSON.parse(data ? data.slice(5) : text);
}

export interface Installation {
  /** Address agents use. */
  mcpUrl: string;
  /** Address this server uses to test it. */
  mcpCheckUrl: string;
  demoSite: string | null;
  aiDrafting: boolean;
}

export function registerMeRoutes(app: FastifyInstance, db: DatabaseSync, { mcpUrl, mcpCheckUrl, demoSite, aiDrafting }: Installation): void {
  /** Who am I: lets the dashboard adapt to the role of the pasted key. */
  app.get("/me", async (req) => {
    const auth = authOf(req);
    const key = auth.keyId
      ? (db.prepare("SELECT name FROM mcp_keys WHERE id = ? AND tenant_id = ?").get(auth.keyId, auth.tenantId) as
          | { name: string }
          | undefined)
      : undefined;
    return { ok: true, tenantId: auth.tenantId, role: auth.role, keyId: auth.keyId, keyName: key?.name ?? null, mcpUrl, demoSite, aiDrafting };
  });

  /**
   * Lists tools on the configured MCP server with the caller's own key, exactly as an agent would.
   * The address comes from the server's configuration, never from the request.
   */
  app.post("/mcp-check", async (req, reply) => {
    if (parse(emptyBody, req.body, reply, "body") === undefined && reply.sent) return reply;
    const key = req.headers["x-mcp-key"];
    if (typeof key !== "string" || !key) {
      return reply.code(400).send({ ok: false, error: "send an API key in x-mcp-key to test it" });
    }
    const started = Date.now();
    const unreachable = (error: string) => ({ ok: true, connected: false, error, tools: [], latencyMs: Date.now() - started });
    try {
      const res = await fetch(mcpCheckUrl, {
        method: "POST",
        headers: {
          "x-mcp-key": key.trim(),
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
        redirect: "error",
        signal: AbortSignal.timeout(5000),
      });
      if (res.status === 401) return unreachable("the MCP server does not know this key; are both servers using the same database?");
      if (!res.ok) return unreachable(`the MCP server answered with status ${res.status}`);
      const parsed = toolsListSchema.safeParse(parseRpcBody(await res.text()));
      if (!parsed.success) return unreachable("the MCP server sent an unexpected answer");
      return {
        ok: true,
        connected: true,
        error: null,
        tools: parsed.data.result.tools.map((t) => t.name),
        latencyMs: Date.now() - started,
      };
    } catch (err) {
      if (err instanceof SyntaxError) return unreachable("the MCP server sent an unexpected answer");
      return unreachable(redactText(`could not reach the MCP server at ${mcpUrl}; is it running?`));
    }
  });
}

import Fastify from "fastify";
import type { IncomingMessage, ServerResponse } from "node:http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { openDatabase, runMigrations, databasePathFromEnv } from "@website-to-agent/database";
import { listApprovedTools, resolveTool, buildInputShape } from "@website-to-agent/tool-registry";
import { actorOf, resolveKey } from "@website-to-agent/auth";
import { limiterFromEnv } from "@website-to-agent/rate-limit";
import { countEvent, logEvent } from "@website-to-agent/observability";
import {
  createExecutionService,
  type ExecuteOutcome,
  type ExecutionServiceOptions,
} from "@website-to-agent/execution";

type ToolResult = { content: { type: "text"; text: string }[]; isError?: boolean };

function toToolResult(outcome: ExecuteOutcome): ToolResult {
  const text = (value: unknown) => [{ type: "text" as const, text: JSON.stringify(value) }];
  if (outcome.kind === "refused") {
    return {
      content: text({
        status: outcome.code,
        error: outcome.error,
        ...(outcome.retryAfterSec ? { retryAfterSec: outcome.retryAfterSec } : {}),
      }),
      isError: true,
    };
  }
  if (outcome.kind === "duplicate") {
    return { content: text({ status: outcome.status, executionId: outcome.executionId }) };
  }
  if (outcome.status === "succeeded") {
    return {
      content: text({
        status: outcome.status,
        executionId: outcome.executionId,
        version: outcome.version,
        extracted: outcome.extracted,
      }),
    };
  }
  return {
    content: text({ status: outcome.status, executionId: outcome.executionId, error: outcome.error ?? "failed" }),
    isError: true,
  };
}

export function buildMcpServer(dbPath?: string, options: Partial<ExecutionServiceOptions> = {}) {
  const app = Fastify({ logger: false });
  const db = openDatabase(dbPath ?? databasePathFromEnv());
  runMigrations(db);
  const executions = createExecutionService(db, { limiter: limiterFromEnv(), ...options });
  app.addHook("onClose", async () => {
    db.close();
  });

  app.get("/health", async () => ({ ok: true, service: "website-to-agent-mcp" }));

  const handleMcp = async (
    req: { headers: Record<string, unknown>; body: unknown; raw: IncomingMessage },
    rawRes: ServerResponse,
    hijack: () => void
  ) => {
    const rawKey = req.headers["x-mcp-key"];
    const auth = typeof rawKey === "string" && rawKey ? resolveKey(db, rawKey.trim()) : null;
    if (!auth) {
      countEvent("auth.failure");
      logEvent("auth.failure", { url: "/mcp" });
      rawRes.writeHead(401, { "content-type": "application/json" });
      rawRes.end(JSON.stringify({ ok: false, error: "unauthorized" }));
      return;
    }
    hijack();
    const caller = { tenantId: auth.tenantId, role: auth.role, actor: actorOf(auth) };
    const server = new McpServer({ name: "website-to-agent", version: "0.1.0" });
    const tools = listApprovedTools(db, auth.tenantId);
    if (tools.length === 0) {
      // No servable tools (none approved, or all disabled): answer tools/list with an
      // empty list instead of "method not found", and refuse any call.
      server.server.registerCapabilities({ tools: {} });
      server.server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: [] }));
      server.server.setRequestHandler(CallToolRequestSchema, (request) => ({
        content: [{ type: "text" as const, text: JSON.stringify({ status: "not_found", error: `unknown tool: ${request.params.name}`.slice(0, 120) }) }],
        isError: true,
      }));
    }
    for (const tool of tools) {
      const resolved = resolveTool(db, auth.tenantId, tool.name);
      if (!resolved) continue;
      const shape = buildInputShape(
        resolved.definition as { inputs?: Record<string, { maxLength?: number; required?: boolean }> }
      );
      server.tool(tool.name, tool.description, shape, async (args) =>
        toToolResult(
          await executions.execute({
            caller,
            target: { toolName: tool.name },
            inputs: args ?? {},
            channel: "mcp",
          })
        )
      );
    }
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    await server.connect(transport);
    try {
      await transport.handleRequest(req.raw, rawRes, req.body);
    } finally {
      await transport.close().catch(() => undefined);
      await server.close().catch(() => undefined);
    }
  };

  app.post("/mcp", async (req, reply) => {
    await handleMcp(req, reply.raw, () => reply.hijack());
  });
  app.get("/mcp", async (req, reply) => {
    await handleMcp(req, reply.raw, () => reply.hijack());
  });
  app.delete("/mcp", async (req, reply) => {
    await handleMcp(req, reply.raw, () => reply.hijack());
  });

  return app;
}

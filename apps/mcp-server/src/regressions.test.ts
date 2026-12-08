import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { openDatabase, runMigrations } from "@website-to-agent/database";
import { createMcpKey, type KeyRole } from "@website-to-agent/auth";
import { buildFixtureServer } from "@website-to-agent/fixture-site";
import { buildMcpServer } from "./server.js";

// Regression tests for the MCP defects recorded in phases/AUDIT.md (B2, B5, B7, B12).

function definition(name: string, assertName = "Student Results") {
  return {
    name,
    version: 1,
    risk: "read_only",
    inputs: { student_id: { type: "string", required: true, maxLength: 40 } },
    preconditions: ["authenticated_session"],
    steps: [
      { navigate: "/students" },
      { fill: { locator: { role: "textbox", name: "Student ID" }, valueFrom: "inputs.student_id" } },
      { click: { locator: { role: "button", name: "Search" } } },
      { assert: { locator: { role: "heading", name: assertName } } },
      { extract: { fields: ["subject", "score", "test_date"] } },
    ],
    output: { type: "object", fields: ["student_id", "results"] },
  };
}

let dir: string;
let dbPath: string;
let fixture: ReturnType<typeof buildFixtureServer>;
let fixtureBase: string;
let app: ReturnType<typeof buildMcpServer>;
let mcpUrl: URL;

function withDb<T>(fn: (db: ReturnType<typeof openDatabase>) => T): T {
  const db = openDatabase(dbPath);
  runMigrations(db);
  try {
    return fn(db);
  } finally {
    db.close();
  }
}

function seedApprovedTool(tenant: string, name: string, def: Record<string, unknown>) {
  return withDb((db) => {
    db.prepare("INSERT OR IGNORE INTO tenants (id, name) VALUES (?, ?)").run(tenant, tenant);
    const connectionId = randomUUID();
    db.prepare(
      "INSERT INTO website_connections (id, tenant_id, base_url, status) VALUES (?, ?, ?, 'active')"
    ).run(connectionId, tenant, fixtureBase);
    const workflowId = randomUUID();
    db.prepare(
      "INSERT INTO workflows (id, tenant_id, connection_id, stable_name, status) VALUES (?, ?, ?, ?, 'approved')"
    ).run(workflowId, tenant, connectionId, name);
    const versionId = randomUUID();
    db.prepare(
      "INSERT INTO workflow_versions (id, workflow_id, tenant_id, version, definition, approved_by, status) VALUES (?, ?, ?, 1, ?, ?, 'approved')"
    ).run(versionId, workflowId, tenant, JSON.stringify(def), "test");
    return { connectionId, workflowId, versionId };
  });
}

function key(tenant: string, role: KeyRole): string {
  return withDb((db) => createMcpKey(db, tenant, `${role}-key`, role).plaintext);
}

async function connect(mcpKey: string): Promise<Client> {
  const transport = new StreamableHTTPClientTransport(mcpUrl, { requestInit: { headers: { "x-mcp-key": mcpKey } } });
  const client = new Client({ name: "regression-test", version: "0.1.0" }, { capabilities: {} });
  await client.connect(transport);
  return client;
}

function textOf(result: Record<string, unknown>): string {
  const content = Array.isArray(result.content) ? (result.content as { text?: string }[]) : [];
  return content.map((c) => c.text ?? "").join("");
}

async function callOutcome(client: Client, name: string, args: Record<string, string>) {
  try {
    const res = await client.callTool({ name, arguments: args });
    return { isError: Boolean(res.isError), text: textOf(res) };
  } catch (err) {
    return { isError: true, text: String(err) };
  }
}

beforeAll(async () => {
  fixture = buildFixtureServer();
  await fixture.listen({ port: 0, host: "127.0.0.1" });
  const fAddr = fixture.server.address();
  fixtureBase = `http://127.0.0.1:${typeof fAddr === "object" && fAddr ? fAddr.port : 0}`;
  dir = mkdtempSync(join(tmpdir(), "w2a-reg-mcp-"));
  dbPath = join(dir, "mcp.db");
  app = buildMcpServer(dbPath);
  await app.listen({ port: 0, host: "127.0.0.1" });
  const addr = app.server.address();
  mcpUrl = new URL(`http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}/mcp`);
});

afterAll(async () => {
  await app.close();
  await fixture.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("audit regressions (mcp)", () => {
  it("B2: a disabled connection removes the tool from MCP and blocks calls", async () => {
    const { connectionId } = seedApprovedTool("t_b2", "search_students", definition("search_students"));
    const operator = key("t_b2", "operator");
    withDb((db) => db.prepare("UPDATE website_connections SET status = 'disabled' WHERE id = ?").run(connectionId));
    const client = await connect(operator);
    try {
      const listed = await client.listTools();
      expect(listed.tools.map((t) => t.name)).not.toContain("search_students");
      const outcome = await callOutcome(client, "search_students", { student_id: "STU-001" });
      expect(outcome.isError).toBe(true);
      expect(outcome.text).not.toContain("succeeded");
    } finally {
      await client.close().catch(() => undefined);
    }
    const runs = withDb((db) => db.prepare("SELECT id FROM execution_runs WHERE tenant_id = 't_b2'").all());
    expect(runs).toHaveLength(0);
  }, 60000);

  it("B5: every MCP tool call writes an execution row and an audit event", async () => {
    seedApprovedTool("t_b5", "search_students", definition("search_students"));
    const operator = key("t_b5", "operator");
    const client = await connect(operator);
    try {
      const outcome = await callOutcome(client, "search_students", { student_id: "STU-002" });
      expect(outcome.isError).toBe(false);
      expect(outcome.text).toContain("STU-002");
    } finally {
      await client.close().catch(() => undefined);
    }
    const { runs, audits } = withDb((db) => ({
      runs: db.prepare("SELECT id, status FROM execution_runs WHERE tenant_id = 't_b5'").all() as {
        id: string;
        status: string;
      }[],
      audits: db
        .prepare("SELECT action, target FROM audit_events WHERE tenant_id = 't_b5' AND action = 'execution.run'")
        .all() as { action: string; target: string }[],
    }));
    expect(runs).toHaveLength(1);
    expect(runs[0].status).toBe("succeeded");
    expect(audits).toEqual([{ action: "execution.run", target: runs[0].id }]);
  }, 60000);

  it("B7: viewer keys cannot execute tools over MCP", async () => {
    seedApprovedTool("t_b7", "search_students", definition("search_students"));
    const viewer = key("t_b7", "viewer");
    const client = await connect(viewer);
    try {
      const outcome = await callOutcome(client, "search_students", { student_id: "STU-001" });
      expect(outcome.isError).toBe(true);
      expect(outcome.text).toContain("forbidden");
    } finally {
      await client.close().catch(() => undefined);
    }
    const runs = withDb((db) => db.prepare("SELECT id FROM execution_runs WHERE tenant_id = 't_b7'").all());
    expect(runs).toHaveLength(0);
  }, 60000);

  it("B12: runner errors returned over MCP are redacted", async () => {
    const secretish = "w2a_0123456789abcdef0123456789abcdef";
    seedApprovedTool("t_b12", "search_students", definition("search_students", secretish));
    const operator = key("t_b12", "operator");
    const client = await connect(operator);
    try {
      const outcome = await callOutcome(client, "search_students", { student_id: "STU-001" });
      expect(outcome.isError).toBe(true);
      expect(outcome.text).toContain("failed");
      expect(outcome.text).not.toContain(secretish);
    } finally {
      await client.close().catch(() => undefined);
    }
  }, 60000);
});

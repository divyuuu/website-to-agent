import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { openDatabase, runMigrations } from "@website-to-agent/database";
import { createMcpKey, type KeyRole } from "@website-to-agent/auth";
import { buildFixtureServer } from "@website-to-agent/fixture-site";
import { buildServer } from "@website-to-agent/api";
import { buildMcpServer } from "./server.js";

// Phase 7 acceptance 3: the REST API and MCP share one execution path, so the same
// call by the same key leaves identical records and both refuse the same things.

const definition = {
  name: "search_students",
  version: 1,
  risk: "read_only",
  inputs: { student_id: { type: "string", required: true, maxLength: 40 } },
  preconditions: ["authenticated_session"],
  steps: [
    { navigate: "/students" },
    { fill: { locator: { role: "textbox", name: "Student ID" }, valueFrom: "inputs.student_id" } },
    { click: { locator: { role: "button", name: "Search" } } },
    { assert: { locator: { role: "heading", name: "Student Results" } } },
    { extract: { fields: ["student_id", "name", "results"], columns: { student_id: "ID", name: "Name", results: "Results" } } },
  ],
  output: { type: "object", fields: ["student_id", "name", "results"] },
};

let dir: string;
let dbPath: string;
let fixture: ReturnType<typeof buildFixtureServer>;
let api: ReturnType<typeof buildServer>;
let mcp: ReturnType<typeof buildMcpServer>;
let mcpUrl: URL;
let owner: { "x-mcp-key": string };
let workflowId: string;
let connectionId: string;

function key(role: KeyRole): string {
  const db = openDatabase(dbPath);
  try {
    runMigrations(db);
    return createMcpKey(db, "tenant_p", `${role}-parity`, role, "test").plaintext;
  } finally {
    db.close();
  }
}

function query<T>(sql: string, ...params: string[]): T[] {
  const db = openDatabase(dbPath);
  try {
    return db.prepare(sql).all(...params) as T[];
  } finally {
    db.close();
  }
}

async function viaApi(mcpKey: string) {
  const res = await api.inject({
    method: "POST",
    url: "/executions",
    headers: { "x-mcp-key": mcpKey },
    payload: { workflowId, inputs: { student_id: "STU-003" } },
  });
  return { http: res.statusCode, body: res.json() as Record<string, unknown> };
}

async function viaMcp(mcpKey: string) {
  const transport = new StreamableHTTPClientTransport(mcpUrl, { requestInit: { headers: { "x-mcp-key": mcpKey } } });
  const client = new Client({ name: "parity-test", version: "0.1.0" }, { capabilities: {} });
  await client.connect(transport);
  try {
    const listed = (await client.listTools()).tools.map((t) => t.name);
    const res = await client.callTool({ name: "search_students", arguments: { student_id: "STU-003" } });
    const content = Array.isArray(res.content) ? (res.content as { text?: string }[]) : [];
    return { listed, isError: Boolean(res.isError), body: JSON.parse(content.map((c) => c.text ?? "").join("")) as Record<string, unknown> };
  } finally {
    await client.close().catch(() => undefined);
  }
}

beforeAll(async () => {
  fixture = buildFixtureServer();
  await fixture.listen({ port: 0, host: "127.0.0.1" });
  const fAddr = fixture.server.address();
  const fixtureBase = `http://127.0.0.1:${typeof fAddr === "object" && fAddr ? fAddr.port : 0}`;
  dir = mkdtempSync(join(tmpdir(), "w2a-parity-"));
  dbPath = join(dir, "parity.db");
  api = buildServer(dbPath);
  mcp = buildMcpServer(dbPath);
  await mcp.listen({ port: 0, host: "127.0.0.1" });
  const addr = mcp.server.address();
  mcpUrl = new URL(`http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}/mcp`);

  owner = { "x-mcp-key": key("owner") };
  const conn = await api.inject({ method: "POST", url: "/connections", headers: owner, payload: { baseUrl: fixtureBase } });
  connectionId = conn.json().id;
  const created = await api.inject({
    method: "POST",
    url: "/workflows",
    headers: owner,
    payload: { stableName: "search_students", connectionId },
  });
  workflowId = created.json().id;
  await api.inject({ method: "POST", url: `/workflows/${workflowId}/propose`, headers: owner, payload: { definition } });
  const approved = await api.inject({ method: "POST", url: `/workflows/${workflowId}/approve`, headers: owner, payload: {} });
  expect(approved.statusCode).toBe(200);
}, 60000);

afterAll(async () => {
  await mcp.close();
  await api.close();
  await fixture.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("api and mcp parity", () => {
  it("records identical execution and audit rows for the same call", async () => {
    const operator = key("operator");
    const a = await viaApi(operator);
    const m = await viaMcp(operator);
    expect(a.http).toBe(200);
    expect(m.isError).toBe(false);
    expect(a.body.status).toBe("succeeded");
    expect(m.body.status).toBe("succeeded");
    expect(m.body.extracted).toEqual(a.body.extracted);
    expect(a.body.extracted).toEqual({
      fields: ["student_id", "name", "results"],
      rows: [{ student_id: "STU-003", name: "Kabir Singh", results: "Science:91" }],
    });

    const runs = query<{ id: string; tenant: string; versionId: string; status: string; idem: string | null }>(
      "SELECT id, tenant_id AS tenant, workflow_version_id AS versionId, status, idempotency_key AS idem FROM execution_runs WHERE id IN (?, ?)",
      String(a.body.executionId),
      String(m.body.executionId)
    );
    expect(runs).toHaveLength(2);
    const withoutId = (r: (typeof runs)[number]) => ({ tenant: r.tenant, versionId: r.versionId, status: r.status, idem: r.idem });
    expect(withoutId(runs[0])).toEqual(withoutId(runs[1]));

    const audits = query<{ tenant: string; actor: string; action: string; target: string }>(
      "SELECT tenant_id AS tenant, actor, action, target FROM audit_events WHERE target IN (?, ?) ORDER BY rowid",
      String(a.body.executionId),
      String(m.body.executionId)
    );
    expect(audits).toHaveLength(2);
    expect(audits.map((r) => ({ tenant: r.tenant, actor: r.actor, action: r.action }))).toEqual([
      { tenant: "tenant_p", actor: audits[0].actor, action: "execution.run" },
      { tenant: "tenant_p", actor: audits[0].actor, action: "execution.run" },
    ]);
    expect(audits[0].actor).toMatch(/^key:/);
  }, 120000);

  it("refuses viewers on both channels", async () => {
    const viewer = key("viewer");
    const before = query("SELECT id FROM execution_runs").length;
    const a = await viaApi(viewer);
    const m = await viaMcp(viewer);
    expect(a.http).toBe(403);
    expect(m.isError).toBe(true);
    expect(m.body.status).toBe("forbidden");
    expect(query("SELECT id FROM execution_runs")).toHaveLength(before);
  }, 60000);

  it("fails closed on both channels when the workflow or the connection is disabled", async () => {
    const operator = key("operator");
    for (const target of [`/workflows/${workflowId}`, `/connections/${connectionId}`]) {
      await api.inject({ method: "POST", url: `${target}/disable`, headers: owner, payload: {} });
      const a = await viaApi(operator);
      const m = await viaMcp(operator);
      expect(a.http).toBe(409);
      expect(m.listed).not.toContain("search_students");
      expect(m.isError).toBe(true);
      await api.inject({ method: "POST", url: `${target}/enable`, headers: owner, payload: {} });
    }
    const back = await viaMcp(operator);
    expect(back.listed).toContain("search_students");
  }, 120000);

  it("keeps serving v1 over MCP while v2 is proposed, then serves v2 under the same name", async () => {
    const operator = key("operator");
    const v2 = {
      ...definition,
      version: 2,
      steps: [
        ...definition.steps.slice(0, 4),
        { extract: { fields: ["student_id", "name"], columns: { student_id: "ID", name: "Name" } } },
      ],
      output: { type: "object", fields: ["student_id", "name"] },
    };
    const proposed = await api.inject({ method: "POST", url: `/workflows/${workflowId}/propose`, headers: owner, payload: { definition: v2 } });
    expect(proposed.statusCode).toBe(200);
    const during = await viaMcp(operator);
    expect(during.body.version).toBe(1);
    expect((during.body.extracted as { fields: string[] }).fields).toEqual(["student_id", "name", "results"]);

    await api.inject({ method: "POST", url: `/workflows/${workflowId}/approve`, headers: owner, payload: { version: 2 } });
    const after = await viaMcp(operator);
    expect(after.listed).toEqual(["search_students"]);
    expect(after.body.version).toBe(2);
    expect((after.body.extracted as { fields: string[] }).fields).toEqual(["student_id", "name"]);
  }, 120000);
});

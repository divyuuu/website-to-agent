import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDatabase, runMigrations } from "@website-to-agent/database";
import { createMcpKey, type KeyRole } from "@website-to-agent/auth";
import { buildServer } from "./index.js";
import { executionLimiter } from "./executions.js";

// Regression tests for the defects recorded in phases/AUDIT.md (B1, B4, B6, B12, B15).

const DEAD_BASE = "http://127.0.0.1:9";

function definition(name: string, version: number) {
  return {
    name,
    version,
    risk: "read_only",
    inputs: { student_id: { type: "string", required: true, maxLength: 40 } },
    preconditions: [],
    steps: [
      { navigate: "/students" },
      { fill: { locator: { role: "textbox", name: "Student ID" }, valueFrom: "inputs.student_id" } },
      { extract: { fields: ["student_id"] } },
    ],
    output: { type: "object", fields: ["student_id"] },
  };
}

let dir: string;
let dbPath: string;
let server: ReturnType<typeof buildServer>;
const savedEnv = { NODE_ENV: process.env.NODE_ENV, ALLOW_HEADER_AUTH: process.env.ALLOW_HEADER_AUTH };

function keyFor(tenant: string, role: KeyRole): string {
  const db = openDatabase(dbPath);
  runMigrations(db);
  const { plaintext } = createMcpKey(db, tenant, `${role}-${Math.random().toString(16).slice(2, 8)}`, role);
  db.close();
  return plaintext;
}

function query<T>(sql: string, ...params: string[]): T[] {
  const db = openDatabase(dbPath);
  try {
    return db.prepare(sql).all(...params) as T[];
  } finally {
    db.close();
  }
}

async function approvedWorkflow(h: Record<string, string>, name: string, baseUrl = DEAD_BASE) {
  const conn = await server.inject({ method: "POST", url: "/connections", headers: h, payload: { baseUrl } });
  expect(conn.statusCode).toBe(201);
  const created = await server.inject({
    method: "POST",
    url: "/workflows",
    headers: h,
    payload: { stableName: name, connectionId: conn.json().id },
  });
  expect(created.statusCode).toBe(201);
  const workflowId = created.json().id as string;
  const proposed = await server.inject({
    method: "POST",
    url: `/workflows/${workflowId}/propose`,
    headers: h,
    payload: { definition: definition(name, 1) },
  });
  expect(proposed.statusCode).toBe(200);
  const approved = await server.inject({ method: "POST", url: `/workflows/${workflowId}/approve`, headers: h, payload: {} });
  expect(approved.statusCode).toBe(200);
  return { workflowId, connectionId: conn.json().id as string };
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "w2a-reg-api-"));
  dbPath = join(dir, "reg.db");
  server = buildServer(dbPath);
  executionLimiter.reset();
  executionLimiter.configure({ maxPerMin: 30, maxConcurrent: 2 });
});

afterEach(async () => {
  await server.close();
  executionLimiter.reset();
  executionLimiter.configure({ maxPerMin: 30, maxConcurrent: 2 });
  process.env.NODE_ENV = savedEnv.NODE_ENV;
  if (savedEnv.ALLOW_HEADER_AUTH === undefined) delete process.env.ALLOW_HEADER_AUTH;
  else process.env.ALLOW_HEADER_AUTH = savedEnv.ALLOW_HEADER_AUTH;
  rmSync(dir, { recursive: true, force: true });
});

describe("audit regressions (api)", () => {
  it("B1: rejected execution requests release their concurrency slot", async () => {
    const h = { "x-mcp-key": keyFor("tenant_a", "operator") };
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) {
      const res = await server.inject({
        method: "POST",
        url: "/executions",
        headers: h,
        payload: { workflowId: "does-not-exist" },
      });
      statuses.push(res.statusCode);
    }
    for (let i = 0; i < 3; i++) {
      const res = await server.inject({ method: "POST", url: "/executions", headers: h, payload: {} });
      statuses.push(res.statusCode);
    }
    expect(statuses).toEqual([404, 404, 404, 404, 400, 400, 400]);
  });

  it("B15: the per-minute limit counts real runs and answers 429 with retry-after", async () => {
    const h = { "x-mcp-key": keyFor("tenant_a", "owner") };
    const { workflowId } = await approvedWorkflow(h, "search_students");
    executionLimiter.configure({ maxPerMin: 1, maxConcurrent: 10 });
    const first = await server.inject({
      method: "POST",
      url: "/executions",
      headers: h,
      payload: { workflowId, inputs: { student_id: "STU-001" } },
    });
    expect(first.statusCode).toBe(200);
    expect(first.json().status).toBe("failed");
    const second = await server.inject({
      method: "POST",
      url: "/executions",
      headers: h,
      payload: { workflowId, inputs: { student_id: "STU-001" } },
    });
    expect(second.statusCode).toBe(429);
    expect(Number(second.headers["retry-after"])).toBeGreaterThan(0);
  }, 60000);

  it("B4: header auth is off outside development", async () => {
    process.env.NODE_ENV = "production";
    delete process.env.ALLOW_HEADER_AUTH;
    const res = await server.inject({ method: "GET", url: "/workflows", headers: { "x-tenant-id": "fresh_tenant" } });
    expect(res.statusCode).toBe(401);
    const tenants = query<{ id: string }>("SELECT id FROM tenants WHERE id = ?", "fresh_tenant");
    expect(tenants).toHaveLength(0);
  });

  it("B4: header auth cannot act for a tenant that already has an owner key", async () => {
    process.env.NODE_ENV = "development";
    delete process.env.ALLOW_HEADER_AUTH;
    keyFor("tenant_a", "owner");
    const res = await server.inject({ method: "GET", url: "/mcp-keys", headers: { "x-tenant-id": "tenant_a" } });
    expect(res.statusCode).toBe(401);
    const boot = await server.inject({ method: "GET", url: "/workflows", headers: { "x-tenant-id": "brand_new" } });
    expect(boot.statusCode).toBe(200);
  });

  it("B6: an approved workflow takes a v2 proposal while v1 stays live", async () => {
    const h = { "x-mcp-key": keyFor("tenant_a", "owner") };
    const { workflowId } = await approvedWorkflow(h, "search_students");
    const v2 = await server.inject({
      method: "POST",
      url: `/workflows/${workflowId}/propose`,
      headers: h,
      payload: { definition: definition("search_students", 2) },
    });
    expect(v2.statusCode).toBe(200);
    expect(v2.json().version).toBe(2);

    const detail = await server.inject({ method: "GET", url: `/workflows/${workflowId}`, headers: h });
    expect(detail.statusCode).toBe(200);
    const versions = detail.json().versions as { version: number; status: string }[];
    expect(versions.map((v) => [v.version, v.status])).toEqual([
      [1, "approved"],
      [2, "proposed"],
    ]);

    const approve = await server.inject({ method: "POST", url: `/workflows/${workflowId}/approve`, headers: h, payload: {} });
    expect(approve.statusCode).toBe(200);
    const rows = query<{ version: number; status: string; approvedBy: string | null; approvedAt: string | null }>(
      "SELECT version, status, approved_by AS approvedBy, approved_at AS approvedAt FROM workflow_versions WHERE workflow_id = ? ORDER BY version",
      workflowId
    );
    expect(rows.map((r) => r.status)).toEqual(["approved", "approved"]);
    for (const r of rows) {
      expect(r.approvedBy).toMatch(/^key:/);
      expect(r.approvedAt).toBeTruthy();
    }
  });

  it("B6: owners can re-enable disabled workflows and connections, and it is audited", async () => {
    const h = { "x-mcp-key": keyFor("tenant_a", "owner") };
    const { workflowId, connectionId } = await approvedWorkflow(h, "search_students");
    for (const url of [`/workflows/${workflowId}`, `/connections/${connectionId}`]) {
      expect((await server.inject({ method: "POST", url: `${url}/disable`, headers: h, payload: {} })).statusCode).toBe(200);
      const on = await server.inject({ method: "POST", url: `${url}/enable`, headers: h, payload: {} });
      expect(on.statusCode).toBe(200);
    }
    const wf = await server.inject({ method: "GET", url: `/workflows/${workflowId}`, headers: h });
    expect(wf.json().workflow.status).toBe("approved");
    const actions = query<{ action: string }>(
      "SELECT action FROM audit_events WHERE tenant_id = ? ORDER BY rowid",
      "tenant_a"
    ).map((r) => r.action);
    expect(actions).toContain("workflow.enable");
    expect(actions).toContain("connection.enable");
  });

  it("B6: operators cannot re-enable", async () => {
    const owner = { "x-mcp-key": keyFor("tenant_a", "owner") };
    const op = { "x-mcp-key": keyFor("tenant_a", "operator") };
    const { workflowId } = await approvedWorkflow(owner, "search_students");
    await server.inject({ method: "POST", url: `/workflows/${workflowId}/disable`, headers: owner, payload: {} });
    const res = await server.inject({ method: "POST", url: `/workflows/${workflowId}/enable`, headers: op, payload: {} });
    expect(res.statusCode).toBe(403);
  });

  it("propose and reject are audited", async () => {
    const h = { "x-mcp-key": keyFor("tenant_a", "owner") };
    const conn = await server.inject({ method: "POST", url: "/connections", headers: h, payload: { baseUrl: DEAD_BASE } });
    const created = await server.inject({
      method: "POST",
      url: "/workflows",
      headers: h,
      payload: { stableName: "search_students", connectionId: conn.json().id },
    });
    const workflowId = created.json().id as string;
    await server.inject({
      method: "POST",
      url: `/workflows/${workflowId}/propose`,
      headers: h,
      payload: { definition: definition("search_students", 1) },
    });
    const rejected = await server.inject({ method: "POST", url: `/workflows/${workflowId}/reject`, headers: h, payload: {} });
    expect(rejected.statusCode).toBe(200);
    const actions = query<{ action: string }>("SELECT action FROM audit_events WHERE target = ?", workflowId).map(
      (r) => r.action
    );
    expect(actions).toEqual(expect.arrayContaining(["workflow.propose", "workflow.reject"]));
  });

  it("B12: non-string execution inputs are rejected with 400 before anything runs", async () => {
    const h = { "x-mcp-key": keyFor("tenant_a", "owner") };
    const { workflowId } = await approvedWorkflow(h, "search_students");
    const res = await server.inject({
      method: "POST",
      url: "/executions",
      headers: h,
      payload: { workflowId, inputs: { student_id: 123 } },
    });
    expect(res.statusCode).toBe(400);
    expect(query("SELECT id FROM execution_runs")).toHaveLength(0);
  });

  it("B12: unknown and oversized inputs are rejected with 400", async () => {
    const h = { "x-mcp-key": keyFor("tenant_a", "owner") };
    const { workflowId } = await approvedWorkflow(h, "search_students");
    for (const inputs of [{ student_id: "x".repeat(41) }, { student_id: "STU-001", extra: "1" }, {}]) {
      const res = await server.inject({ method: "POST", url: "/executions", headers: h, payload: { workflowId, inputs } });
      expect(res.statusCode).toBe(400);
    }
    expect(query("SELECT id FROM execution_runs")).toHaveLength(0);
  });

  it("viewers cannot execute", async () => {
    const owner = { "x-mcp-key": keyFor("tenant_a", "owner") };
    const viewer = { "x-mcp-key": keyFor("tenant_a", "viewer") };
    const { workflowId } = await approvedWorkflow(owner, "search_students");
    const res = await server.inject({
      method: "POST",
      url: "/executions",
      headers: viewer,
      payload: { workflowId, inputs: { student_id: "STU-001" } },
    });
    expect(res.statusCode).toBe(403);
  });
});

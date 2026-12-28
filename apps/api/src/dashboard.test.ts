import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDatabase } from "@website-to-agent/database";
import type { SiteInspection } from "@website-to-agent/inspection";
import { TenantLimiter } from "@website-to-agent/rate-limit";
import { buildServer, type ServerOptions } from "./index.js";
import { keyHeaders } from "./test-support.js";

// Read endpoints, inspections and static hosting for the dashboard (Phase 8).

const PAGE: SiteInspection = {
  path: "/students",
  title: "Students",
  controls: [{ role: "textbox", name: "Student ID" }],
  tables: [{ headers: ["ID"], rowCount: 1 }],
  links: [],
  lists: [], asksForSignIn: false,
};

let dir: string;
let dbPath: string;
let server: ReturnType<typeof buildServer>;
let owner: Record<string, string>;
let viewer: Record<string, string>;
let other: Record<string, string>;
const mcp: Server[] = [];

function start(options: ServerOptions = {}): void {
  server = buildServer(dbPath, { webDist: join(dir, "missing"), inspections: { inspector: async () => PAGE }, ...options });
}

function sql(statement: string, ...params: (string | number | null)[]): void {
  const db = openDatabase(dbPath);
  db.prepare(statement).run(...params);
  db.close();
}

const get = (url: string, headers: Record<string, string> = owner) => server.inject({ method: "GET", url, headers });
const post = (url: string, payload: object = {}, headers: Record<string, string> = owner) =>
  server.inject({ method: "POST", url, headers, payload });

async function seedWorkflow(name = "search_students"): Promise<{ connectionId: string; workflowId: string }> {
  const connectionId = (await post("/connections", { baseUrl: "http://127.0.0.1:9" })).json().id;
  const workflowId = (await post("/workflows", { stableName: name, connectionId })).json().id;
  const definition = {
    name,
    version: 1,
    risk: "read_only",
    inputs: {},
    steps: [{ navigate: "/" }],
    output: { type: "object", fields: ["id"] },
  };
  expect((await post(`/workflows/${workflowId}/propose`, { definition })).statusCode).toBe(200);
  return { connectionId, workflowId };
}

function seedRuns(workflowId: string, count: number): void {
  for (let i = 1; i <= count; i++) {
    sql(
      `INSERT INTO execution_runs (id, tenant_id, workflow_version_id, status, duration_ms, result_json, error)
       SELECT ?, 't1', id, ?, ?, ?, ? FROM workflow_versions WHERE workflow_id = ?`,
      `run-${i}`,
      i % 2 ? "succeeded" : "failed",
      i * 10,
      i % 2 ? JSON.stringify({ fields: ["id"], rows: [{ id: `row-${i}` }] }) : null,
      i % 2 ? null : "assertion failed: Results",
      workflowId
    );
  }
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "w2a-dash-"));
  dbPath = join(dir, "t.db");
  owner = keyHeaders(dbPath, "t1", "owner");
  viewer = keyHeaders(dbPath, "t1", "viewer");
  other = keyHeaders(dbPath, "t2", "owner");
  start();
});

afterEach(async () => {
  await server.close();
  await Promise.all(mcp.splice(0).map((s) => new Promise((done) => s.close(done))));
  rmSync(dir, { recursive: true, force: true });
});

describe("dashboard read endpoints", () => {
  it("requires a key on every new route", async () => {
    for (const url of ["/connections", "/executions", "/executions/x", "/audit-events", "/inspections/x", "/me", "/workflows/x/versions/1"]) {
      expect((await get(url, {})).statusCode, url).toBe(401);
    }
    expect((await post("/inspections", {}, {})).statusCode).toBe(401);
    expect((await post("/mcp-check", {}, {})).statusCode).toBe(401);
  });

  it("needs a key for encoded paths too, and hides nothing behind a 500", async () => {
    for (const url of ["/%6de", "/%65xecutions", "/m%65trics"]) expect((await get(url, {})).statusCode, url).toBe(401);
    expect((await post("/%6dcp-keys", { name: "x", role: "owner" }, {})).statusCode).toBe(401);
    expect((await get("/%6de", viewer)).json()).toMatchObject({ role: "viewer" });
  });

  it("answers unknown routes and internal errors without details", async () => {
    server.get("/boom", async () => {
      throw new Error("SQLITE detail at C:/secret/path");
    });
    const missing = await get("/nope", {});
    expect([missing.statusCode, missing.json()]).toEqual([404, { ok: false, error: "not found" }]);
    const boom = await get("/boom");
    expect([boom.statusCode, boom.json()]).toEqual([500, { ok: false, error: "internal error" }]);
  });

  it("GET /me describes the key without revealing it", async () => {
    const res = await get("/me", viewer);
    expect(res.json()).toMatchObject({ ok: true, tenantId: "t1", role: "viewer", keyName: "viewer-test-key" });
    expect(res.json().mcpUrl).toMatch(/\/mcp$/);
    expect(res.body).not.toContain(viewer["x-mcp-key"]);
  });

  it("GET /connections lists only the caller's websites", async () => {
    await seedWorkflow();
    const mine = (await get("/connections", viewer)).json().connections;
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ baseUrl: "http://127.0.0.1:9", status: "active", workflowCount: 1 });
    expect((await get("/connections", other)).json().connections).toEqual([]);
  });

  it("GET /workflows/:id/versions/:n returns one version, tenant-scoped", async () => {
    const { workflowId } = await seedWorkflow();
    const ok = await get(`/workflows/${workflowId}/versions/1`, viewer);
    expect(ok.json().version).toMatchObject({ version: 1, status: "proposed", definition: { name: "search_students" } });
    expect((await get(`/workflows/${workflowId}/versions/2`)).statusCode).toBe(404);
    expect((await get(`/workflows/${workflowId}/versions/zero`)).statusCode).toBe(400);
    expect((await get(`/workflows/${workflowId}/versions/1`, other)).statusCode).toBe(404);
  });

  it("GET /executions pages newest first, filters, and stays in the tenant", async () => {
    const { workflowId } = await seedWorkflow();
    seedRuns(workflowId, 5);
    const first = (await get("/executions?limit=2", viewer)).json();
    expect(first.executions.map((r: { id: string }) => r.id)).toEqual(["run-5", "run-4"]);
    expect(first.executions[0]).toMatchObject({ workflowId, workflowName: "search_students", version: 1, status: "succeeded" });
    expect(first.executions[0]).not.toHaveProperty("seq");
    const second = (await get(`/executions?limit=2&before=${first.nextBefore}`)).json();
    expect(second.executions.map((r: { id: string }) => r.id)).toEqual(["run-3", "run-2"]);
    const last = (await get(`/executions?limit=2&before=${second.nextBefore}`)).json();
    expect(last.executions.map((r: { id: string }) => r.id)).toEqual(["run-1"]);
    expect(last.nextBefore).toBeNull();

    const failed = (await get(`/executions?status=failed&workflowId=${workflowId}`)).json().executions;
    expect(failed.map((r: { id: string }) => r.id)).toEqual(["run-4", "run-2"]);
    expect(failed[0].error).toBe("assertion failed: Results");
    expect((await get("/executions", other)).json().executions).toEqual([]);
  });

  it("rejects paging values out of bounds and unknown filters", async () => {
    for (const q of ["limit=0", "limit=101", "limit=abc", "before=0", "nope=1"]) {
      expect((await get(`/executions?${q}`)).statusCode, q).toBe(400);
      expect((await get(`/audit-events?${q}`)).statusCode, q).toBe(400);
    }
    expect((await get("/executions?status=weird")).statusCode).toBe(400);
    expect((await get("/audit-events?action=DROP%20TABLE")).statusCode).toBe(400);
  });

  it("GET /executions/:id includes the stored result", async () => {
    const { workflowId } = await seedWorkflow();
    seedRuns(workflowId, 2);
    const ok = (await get("/executions/run-1", viewer)).json().execution;
    expect(ok).toMatchObject({ status: "succeeded", durationMs: 10, error: null, result: { rows: [{ id: "row-1" }] } });
    expect((await get("/executions/run-2")).json().execution).toMatchObject({ status: "failed", result: null });
    expect((await get("/executions/run-1", other)).statusCode).toBe(404);
  });

  it("GET /audit-events shows readable names, filters by action and stays in the tenant", async () => {
    const { workflowId } = await seedWorkflow();
    const all = (await get("/audit-events", viewer)).json().events;
    expect(all[0]).toMatchObject({ action: "workflow.propose", actorName: "owner-test-key", targetName: "search_students" });
    const keys = (await get("/audit-events?action=key.create&limit=1")).json();
    expect(keys.events).toHaveLength(1);
    expect(keys.nextBefore).not.toBeNull();
    seedRuns(workflowId, 1);
    sql("INSERT INTO audit_events (id, tenant_id, actor, action, target) VALUES ('ran', 't1', 'cli', 'execution.run', 'run-1')");
    expect((await get("/audit-events?action=execution.run")).json().events[0]).toMatchObject({ targetName: "search_students" });
    const theirs = (await get("/audit-events", other)).json().events;
    expect(theirs.every((e: { action: string }) => e.action === "key.create")).toBe(true);
  });
});

describe("inspections", () => {
  async function finished(id: string, headers = owner) {
    for (let i = 0; i < 50; i++) {
      const { inspection } = (await get(`/inspections/${id}`, headers)).json();
      if (inspection.status !== "running") return inspection;
      await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error("inspection did not finish");
  }

  it("runs in the background and returns what is on the page", async () => {
    const { connectionId } = await seedWorkflow();
    const res = await post("/inspections", { connectionId, path: "/students", signIn: true });
    expect(res.statusCode).toBe(202);
    const done = await finished(res.json().id);
    expect(done).toMatchObject({ status: "succeeded", path: "/students", signedIn: true, result: PAGE });
    expect((await get("/audit-events?action=inspection.run")).json().events).toHaveLength(1);
    expect((await get(`/inspections/${res.json().id}`, other)).statusCode).toBe(404);
  });

  it("validates input, role, tenant and connection state", async () => {
    const { connectionId } = await seedWorkflow();
    for (const path of ["https://evil.example", "//evil.example", "/../etc", "students"]) {
      expect((await post("/inspections", { connectionId, path })).statusCode, path).toBe(400);
    }
    expect((await post("/inspections", { connectionId, path: "/" }, viewer)).statusCode).toBe(403);
    expect((await post("/inspections", { connectionId, path: "/" }, other)).statusCode).toBe(404);
    await post(`/connections/${connectionId}/disable`);
    expect((await post("/inspections", { connectionId, path: "/" })).statusCode).toBe(409);
  });

  it("reports failures redacted, frees the slot, and limits parallel runs", async () => {
    await server.close();
    let release = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const inspector = async () => {
      await gate;
      throw new Error("login failed: password=hunter2 rejected");
    };
    start({ inspections: { inspector, limiter: new TenantLimiter({ maxPerMin: 10, maxConcurrent: 1 }) } });
    const { connectionId } = await seedWorkflow();
    const first = await post("/inspections", { connectionId, path: "/" });
    expect(first.statusCode).toBe(202);
    const second = await post("/inspections", { connectionId, path: "/" });
    expect(second.statusCode).toBe(429);
    expect(second.headers["retry-after"]).toBeDefined();
    release();
    const failed = await finished(first.json().id);
    expect(failed.status).toBe("failed");
    expect(failed.error).toContain("[redacted]");
    expect(failed.error).not.toContain("hunter2");
    expect((await post("/inspections", { connectionId, path: "/" })).statusCode).toBe(202);
  });

  it("reports an interrupted run as failed", async () => {
    const { connectionId } = await seedWorkflow();
    sql(
      "INSERT INTO inspections (id, tenant_id, connection_id, path, created_at) VALUES ('old', 't1', ?, '/', datetime('now', '-10 minutes'))",
      connectionId
    );
    expect((await get("/inspections/old")).json().inspection).toMatchObject({ status: "failed", error: expect.stringMatching(/interrupted/) });
  });
});

describe("POST /mcp-check", () => {
  async function fakeMcp(status: number, body: string): Promise<string> {
    const s = createServer((_req, res) => res.writeHead(status, { "content-type": "text/event-stream" }).end(body));
    mcp.push(s);
    await new Promise<void>((done) => s.listen(0, "127.0.0.1", done));
    return `http://127.0.0.1:${(s.address() as AddressInfo).port}/mcp`;
  }
  async function check(mcpUrl: string) {
    await server.close();
    start({ mcpUrl });
    return (await post("/mcp-check")).json();
  }

  it("lists the tools an agent would see", async () => {
    const url = await fakeMcp(200, 'event: message\ndata: {"result":{"tools":[{"name":"search_students"}]},"jsonrpc":"2.0","id":1}\n\n');
    expect(await check(url)).toMatchObject({ connected: true, tools: ["search_students"], error: null });
  });

  it("can use an internal address, while agents and messages get the public one", async () => {
    const url = await fakeMcp(200, '{"result":{"tools":[]}}');
    vi.stubEnv("MCP_PUBLIC_URL", "https://mcp.example.com/mcp");
    vi.stubEnv("MCP_INTERNAL_URL", url);
    await server.close();
    start();
    expect((await post("/mcp-check")).json()).toMatchObject({ connected: true });
    expect((await get("/me")).json().mcpUrl).toBe("https://mcp.example.com/mcp");
    vi.unstubAllEnvs();
  });

  it("explains every failure without throwing", async () => {
    expect(await check(await fakeMcp(401, "{}"))).toMatchObject({ connected: false, error: expect.stringMatching(/same database/) });
    expect(await check(await fakeMcp(500, "{}"))).toMatchObject({ connected: false, error: expect.stringMatching(/status 500/) });
    expect(await check(await fakeMcp(200, "not json"))).toMatchObject({ connected: false, error: expect.stringMatching(/unexpected answer/) });
    expect(await check("http://127.0.0.1:9/mcp")).toMatchObject({ connected: false, error: expect.stringMatching(/is it running/) });
  });
});

describe("/app static hosting", () => {
  it("explains how to build when there is no build", async () => {
    const res = await get("/app/", {});
    expect(res.statusCode).toBe(503);
    expect(res.body).toContain("pnpm build");
  });

  it("serves the app, falls back for client routes, and never leaves the build folder", async () => {
    const dist = join(dir, "dist");
    mkdirSync(join(dist, "assets"), { recursive: true });
    writeFileSync(join(dist, "index.html"), "<title>dash</title>");
    writeFileSync(join(dist, "assets", "app-abc.js"), "1");
    writeFileSync(join(dir, "secret.txt"), "top secret");
    await server.close();
    start({ webDist: dist });
    for (const url of ["/", "/admin", "/app"]) expect((await get(url, {})).headers.location, url).toBe("/app/");
    for (const url of ["/app/", "/app/workflows/123"]) {
      const res = await get(url, {});
      expect(res.statusCode).toBe(200);
      expect(res.body).toContain("dash");
      expect(res.headers["cache-control"]).toBe("no-cache");
      expect(res.headers["content-security-policy"]).toContain("script-src 'self'");
      expect(res.headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    }
    const asset = await get("/app/assets/app-abc.js", {});
    expect(asset.headers["cache-control"]).toContain("immutable");
    expect((await get("/app/assets/missing.js", {})).statusCode).toBe(404);
    for (const url of ["/app/assets/../../secret.txt", "/app/assets/..%2f..%2fsecret.txt", "/app/assets/%2e%2e/%2e%2e/secret.txt"]) {
      expect((await get(url, {})).body, url).not.toContain("top secret");
    }
  });
});
